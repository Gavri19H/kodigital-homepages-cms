// P05 old-side capture (PLAN-P05 W01b): what the old editor really stores for each widget, action, unbound and
// read-only control of look/map. The probe (dyn-look-behaviour-probe.ts) can write only scalar rows; these are driven:
// the part is opened in the real inspector of a local copy, each value is set by a real press, Studio Save is pressed,
// and the difference of the stored record is the capture. Nothing here is computed from a binding.
//
//   npx tsx test/helpers/dyn-look-p05-oldside.ts --base http://127.0.0.1:975<n> --ids <ids of dyn-look-p05-fixture-load>
//     --out <captures.json> [--only <regex over control ids>] [--option <name>] [--pages 4]
//     [--list: set and save nothing, only name what each row offers, in <out>-requests.json]
//
// --out holds { "<control>": { "<option or sample>": [{ owner, path, value }] } } (value null = the save removed the
// field, [] = the control was set and nothing was stored; "<new row id>", "<media key>",
// "@section:<entry>" = ids that differ in every run). Beside it: <out>-requests.json, the save request of each
// capture, and <out>-problems.json, every control or option that could not be captured, with the reason.
//
// Two rules decide where a control is driven:
//  - A part is driven on a copy of its fixture section that no funnel uses. On a section of a newer-engine funnel a save
//    moves mapped old fields into the looks (write-through); a section no funnel uses keeps today's path byte for byte
//    (sections-handlers.ts writeLooksThrough), so the capture is the old side for mapped rows too.
//  - Each value starts from the same stored part. A value that is already set is captured by setting another one first,
//    so every capture is the difference of exactly one press.
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright";

// Page code below runs in the browser; api/ has no browser types (tsconfig lib).
declare const document: any;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
export interface OldWrite { owner: string; path: string; value: unknown }
/** Option label or sample name → what the save stored. */
export type Capture = Record<string, OldWrite[]>;
/** Option → stored path → stored value (a family spec's `old_writes`, PLAN-P05 §3.2). */
export type OldWrites = Record<string, Record<string, unknown>>;

/** The single fields of a stored value: an object is its fields, a list (or an empty object) is one value. */
function fields(path: string, value: unknown): [string, unknown][] {
  return isObj(value) && Object.keys(value).length ? Object.entries(value).flatMap(([k, v]) => fields(`${path}.${k}`, v)) : [[path, value]];
}
const under = (path: string, root: string) => path === root || path.startsWith(`${root}.`);

/** One line per difference between a spec's `old_writes` and the captured save. A value written as one object and the
 *  same value written field by field are equal; a difference is named once, at the highest path either side writes. */
export function oldWritesFaults(control: string, oldWrites: OldWrites, capture: Capture): string[] {
  const show = (v: unknown) => v === null ? "removed" : JSON.stringify(v);
  return [...new Set([...Object.keys(oldWrites), ...Object.keys(capture)])].flatMap(option => {
    if (!oldWrites[option]) return [`${control} "${option}": the old editor offers it, the spec has no old_writes for it`];
    if (!capture[option]) return [`${control} "${option}": in old_writes, but never captured from the old editor`];
    const spec = Object.entries(oldWrites[option]), saved = capture[option].map(w => [w.path, w.value] as [string, unknown]);
    const paths = [...new Set([...spec, ...saved].map(([path]) => path))];
    return paths.filter(p => !paths.some(q => q !== p && under(p, q))).flatMap(root => {
      const [want, got] = [spec, saved].map(writes => writes.filter(([p]) => under(p, root)));
      if (!got!.length) return [`${control} "${option}" ${root}: the spec says ${show(want![0]![1])}, the save did not write it`];
      if (!want!.length) return [`${control} "${option}" ${root}: the save stored ${show(got![0]![1])}, the spec leaves it out`];
      const [a, b] = [want, got].map(writes => Object.fromEntries(writes!.flatMap(([p, v]) => fields(p, v))));
      return isDeepStrictEqual(a, b) ? [] : [`${control} "${option}" ${root}: the spec says ${JSON.stringify(a)}, the save stored ${JSON.stringify(b)} (null = removed)`];
    });
  });
}

/** The fields that differ. A new object is given field by field, so a value has one path whether or not its group was
 *  there before; what is gone is named at the highest path (an emptied group can draw differently from none). */
export function changes(before: unknown, after: unknown, path = ""): { path: string; value: unknown }[] {
  if (isDeepStrictEqual(before, after)) return [];
  if (!isObj(after) || (before !== undefined && !isObj(before)) || (before === undefined && !Object.keys(after).length)) return [{ path, value: after ?? null }];
  const old = before as Obj | undefined ?? {};
  return [...new Set([...Object.keys(old), ...Object.keys(after)])]
    .flatMap(k => changes(old[k], after[k], path ? `${path}.${k}` : k));
}

// The drivers below run only on a local copy.

/** One thing a person can press or fill in a control's row, as the page shows it. */
interface Field {
  i: number; kind: "button" | "select" | "checkbox" | "radio" | "number" | "color" | "text"; label: string; value: string;
  on: boolean; disabled: boolean; choices: { value: string; text: string }[]; min: string; max: string;
}
/** One value of the plan's sampling rule: `name` is its key in the capture. */
interface Sample { name: string; field: number; value?: string | boolean; pressed: string; already: boolean }
interface Control { id: string; entry: string; t: string; unit?: string; options?: { label: string }[]; readonly: boolean; owner: string;
  /** The row that draws this one's field, where the old editor does not draw it twice. */
  row: string }

const FIELDS = "button,input:not([type=hidden]):not([type=file]),select,textarea";
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}%+]+/gu, " ").trim();

async function fieldsOf(page: Page, control: string): Promise<Field[] | string> {
  return page.evaluate(({ control, FIELDS }) => {
    const row = document.querySelector(`[data-insp-control="${control}"]`);
    if (!row) return "the control is not in the panel";
    if (!row.checkVisibility()) return "the panel hides this control for this part";
    const text = (el: any) => String(el?.textContent ?? "").trim().replace(/\s+/g, " ");
    return [...row.querySelectorAll(FIELDS)].flatMap((el: any, i: number) => {
      if (!(el.closest("label,.toggle,.switch") ?? el).checkVisibility()) return [];
      const type = el.tagName === "SELECT" ? "select" : el.tagName === "BUTTON" ? "button" : el.type;
      const kind = ["button", "select", "checkbox", "radio", "number", "color"].includes(type) ? type : "text";
      const own = el.closest("label") ?? (el.id ? document.querySelector(`label[for="${el.id}"]`) : null);
      return [{
        i, kind, value: el.value ?? "", disabled: !!el.disabled, min: el.min ?? "", max: el.max ?? "",
        label: kind === "button" ? el.getAttribute("data-insp-option") ?? text(el)
          : el.getAttribute("aria-label") ?? (kind === "select" ? "" : text(own)),
        on: kind === "button" ? el.getAttribute("aria-pressed") === "true" : !!el.checked,
        choices: kind === "select" ? [...el.options].map((o: any) => ({ value: o.value, text: text(o) })) : [],
      }];
    });
  }, { control, FIELDS }) as Promise<Field[] | string>;
}

/** Words for a text field; an address where the field takes one. */
const sampleText = (label: string) => /address.?name/i.test(label) ? "sample-screen" : /\btel\b|phone/i.test(label) ? "+1 555 123 4567"
  : /url|web address|image.?address|\blink\b(?! label)|href/i.test(label) && !/bold/i.test(label) ? "/sample-page" : "Sample words";

/** min, max and middle of a range, or 2 and 32. */
function numbers(unit: string | undefined, min: string, max: string): string[] {
  const range = /(-?\d+(?:\.\d+)?)\s*[–-]\s*(-?\d+(?:\.\d+)?)/.exec(unit ?? "") ?? (min !== "" && max !== "" ? ["", min, max] : null);
  if (!range) return ["2", "32"];
  const [low, high] = [Number(range[1]), Number(range[2])], middle = (low + high) / 2;
  return [low, high, Number.isInteger(low) && Number.isInteger(high) ? Math.round(middle) : Number(middle.toFixed(2))].map(String);
}

/** The catalogue's words for an option that the old editor names in other words. */
const SAME: Readonly<Record<string, string>> = { "All together": "All at once", "One after another": "One by one", "Same as above": "Theme default" };
/** The sampling rule (PLAN-P05 W01b) for what the row shows; `lost` = catalogue options with nothing to press. */
export function samplesOf(control: Control, fields: Field[]): { samples: Sample[]; lost: string[] } {
  const samples: Sample[] = [], used = new Set<number>(), lost: string[] = [];
  const add = (name: string, f: Field, value?: string | boolean, pressed = f.label) => {
    used.add(f.i);
    samples.push({ name, field: f.i, value, pressed,
      already: f.kind === "button" || f.kind === "radio" ? f.on : f.kind === "checkbox" ? f.on === value : f.value === value });
  };
  // The catalogue's options: a button, a radio or a choice of a list, by its words, else by its place in a list as long.
  const options = control.options?.map(o => o.label) ?? [];
  const picks = fields.flatMap(f => f.kind === "button" || f.kind === "radio" ? [{ f, text: f.label, value: undefined as string | undefined }]
    : f.kind === "select" ? f.choices.map(c => ({ f, text: c.text, value: c.value as string | undefined })) : []);
  const group = picks.filter(p => p.f.kind === picks[0]?.f.kind && (p.f.kind !== "select" || p.f.i === picks[0]!.f.i));
  options.forEach((label, at) => {
    const pick = picks.find(p => p.text === label) ?? picks.find(p => p.text === SAME[label]) ?? picks.find(p => words(p.text) === words(label) && !used.has(p.f.i))
      ?? picks.find(p => words(p.text) && (words(p.text).startsWith(words(label)) || words(label).startsWith(words(p.text))))
      ?? (group.length === options.length ? group[at] : undefined);
    if (pick) add(label, pick.f, pick.value, pick.text); else lost.push(label);
  });
  // Everything else in the row, each by its own type.
  const rest = fields.filter(f => !used.has(f.i) && (f.kind !== "button" || (!options.length && !/^add to theme$/i.test(f.label))));
  const single = control.t === "color" && rest.filter(f => f.kind === "select").length === 1;
  const title = (f: Field, value: string) => {
    const name = rest.length > 1 && !single && f.label ? `${f.label}: ${value}` : value;
    const same = samples.filter(s => s.name === name || s.name.startsWith(`${name} (`)).length;
    return same ? `${name} (${same + 1})` : name;
  };
  for (const f of rest) {
    if (f.label === "Edit row") continue; // shows the row's own fields, which are controls of their own; it stores nothing
    if (f.kind === "button" || f.kind === "radio") add(f.label, f);
    else if (f.kind === "checkbox") { add(title(f, "on"), f, true); add(title(f, "off"), f, false); }
    else if (f.kind === "number") for (const n of numbers(control.unit, f.min, f.max)) add(title(f, n), f, n);
    else if (f.kind === "select") {
      const roles = f.choices.filter(c => c.value === "accent" || c.value === "error");
      const own = fields.some(x => x.kind === "color");
      if (roles.length === 2) for (const c of own ? roles.filter(r => r.value === "accent") : roles) add(title(f, c.value), f, c.value);
      else for (const c of f.choices) add(title(f, c.text), f, c.value, c.text);
    } else if (f.kind === "color") add(title(f, "#336699"), f, "#336699");
    else if (!/hex code$/.test(f.label)) { const text = sampleText(f.label || control.id); add(title(f, text), f, text); }
  }
  // A fine-tune row is a pad of 4 px arrows with a Reset: minus and plus half its range on both axes, from 0.
  const reach = /fine-tune-position-up-to-(\d+)-px/.exec(control.id)?.[1], pad = fields.find(f => f.label === "Reset");
  if (reach && pad) for (const [name, arrows] of [[`-${+reach / 2} px`, "←↑"], [`+${+reach / 2} px`, "→↓"]] as const) {
    samples.push({ name, field: pad.i, value: arrows.repeat(+reach / 8), pressed: name, already: false });
  }
  return { samples, lost };
}

/** Where a control is driven: how its records are put back, opened, read and saved. */
interface Place {
  /** Stores the starting records again and gives the page to open; `prep` = settings the control needs to be shown. */
  reset(control: Control): Promise<string>;
  /** Selects what shows the control's entry. */
  open(page: Page, control: Control): Promise<void>;
  /** Every record a save here can touch, by owner word. */
  read(): Promise<Record<string, unknown>>;
  save: string;
  /** The ids of the records made for this control, by the name the capture gives them. */
  names?(): Record<string, string>;
}
interface Write { method: string; path: string; body: unknown; status?: number; reply?: string }

/** The writes a page sends (previews and checks are not writes), and a wait until they are answered. */
function watchWrites(page: Page) {
  const writes: Write[] = [];
  let open = 0;
  const isWrite = (method: string, url: string) => method !== "GET" && method !== "HEAD" && /\/api\/admin\//.test(url)
    && !/\/(preview|check-save|check|plan|validate[^/]*|compare|summary)\b/.test(new URL(url).pathname);
  page.on("request", r => {
    if (!isWrite(r.method(), r.url())) return;
    const url = new URL(r.url()), write: Write = { method: r.method(), path: url.pathname + url.search, body: null };
    try { write.body = r.postDataJSON(); } catch { write.body = r.postData(); }
    writes.push(write); open++;
    void r.response().then(async res => {
      write.status = res?.status();
      if (res && !res.ok()) write.reply = (await res.text().catch(() => "")).slice(0, 600);
    }).catch(() => {}).finally(() => { open--; });
  });
  return {
    take: () => writes.splice(0),
    async settle(first: number): Promise<void> {
      for (let waited = 0; waited < first && !writes.length; waited += 50) await page.waitForTimeout(50);
      for (let quiet = 0; quiet < 200;) { await page.waitForTimeout(50); quiet = open ? 0 : quiet + 50; }
    },
  };
}

/** The reviews' slides buttons tell the panel nothing by themselves: they are stored with the next change of another field of
 *  their group (r6/p11.ts). So another field is touched that leaves its own value as it was. */
const TOUCH: Readonly<Record<string, Readonly<Record<string, string>>>> = { "part-reviews/animation/slides": {
  "Every 4 s": "the press alone stores nothing: 4 typed again in Seconds per slide",
  Off: "the press alone stores nothing: On phones, visitors can swipe switched off and on again" } };
async function touch(page: Page, name: string): Promise<void> {
  const row = (id: string) => page.locator(`[data-insp-control="part-reviews/animation/${id}"] input`).first();
  if (name === "Off") for (let i = 0; i < 2; i++) await row("on-phones-visitors-can-swipe").evaluate((el: any) => el.click());
  else { await row("seconds-per-slide").fill(""); await row("seconds-per-slide").fill("4"); await row("seconds-per-slide").blur(); }
  await page.waitForTimeout(120);
}

async function put(page: Page, control: Control, s: Sample): Promise<void> {
  const field = page.locator(`[data-insp-control="${control.row}"]`).locator(FIELDS).nth(s.field);
  const kind = await field.evaluate((el: any) => el.tagName === "SELECT" ? "select" : el.tagName === "BUTTON" ? "button" : el.type as string);
  if (await field.isDisabled()) throw new Error(`"${s.pressed}" is switched off: ${await field.getAttribute("title") ?? "no reason shown"}`);
  if (/^[+-]\d+ px$/.test(s.name)) {
    const arrows = page.locator(`[data-insp-control="${control.row}"] button`);
    await field.click();
    for (const arrow of s.value as string) await arrows.filter({ hasText: arrow }).first().click();
    return page.waitForTimeout(120);
  }
  if (/^generate$/i.test(s.pressed)) throw new Error("not pressed: it asks an outside service for a picture");
  const files = page.waitForEvent("filechooser", { timeout: 2000 }).catch(() => null);
  if (kind === "select") await field.selectOption(s.value as string);
  else if (["button", "checkbox", "radio"].includes(kind)) {
    // The switch or the picture is drawn over the real input: press the input itself when the pointer cannot reach it.
    await field.click({ timeout: 1500 }).catch(() => field.evaluate((el: any) => el.click()));
  } else if (kind === "color") {
    // The browser's own colour window cannot be driven: the picked colour is put into the field, as that window does.
    await field.evaluate((el: any, v: any) => { el.value = v; for (const t of ["input", "change"]) el.dispatchEvent(new el.ownerDocument.defaultView.Event(t, { bubbles: true })); }, s.value);
  } else {
    await field.fill(s.value as string);
    await field.evaluate((el: any) => el.dispatchEvent(new (el.ownerDocument.defaultView.Event)("change", { bubbles: true })));
    await field.blur();
  }
  await page.waitForTimeout(120);
  if (TOUCH[control.id]?.[s.name]) await touch(page, s.name);
  if (kind === "button" && /upload|library|^choose|pick from|choose an image/i.test(s.pressed)) await giveFile(page, await files, /font/i.test(s.pressed));
  if (kind === "button" && /^(\+ ?)?add\b/i.test(s.pressed)) await fillNewEntry(page, control);
  // "Custom (drag the edge)" of a height only shows the handle on the canvas: the drag stores the value.
  if (/^Custom \(drag/.test(s.pressed) && /height$/.test(control.id)) {
    const save = page.locator("#lg-section-save");
    for (let i = 0; i < 3 && !await save.isEnabled(); i++) await dragBottomEdge(page, i < 2 ? 40 : -16); // the canvas may still be drawing; a part at its largest only shrinks
    if (!await save.isEnabled()) throw new Error("the drag of the bottom edge changed nothing");
  }
}

/** A 1 × 1 picture and the shortest file the font upload takes for a font (it reads the first four letters). */
const PICTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const FONT = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(60)]);
type Chooser = { setFiles(file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> };
/** Answers an upload with a file of our own, or a media library with its first picture. */
async function giveFile(page: Page, chooser: Chooser | null, font: boolean): Promise<void> {
  if (chooser) {
    await chooser.setFiles(font ? { name: "sample.woff2", mimeType: "font/woff2", buffer: FONT } : { name: "sample.png", mimeType: "image/png", buffer: PICTURE });
    await page.waitForTimeout(700);
  }
  if (await changed(page)) return;
  const pick = page.locator("[data-media-pick]:visible").first();
  if (!await pick.waitFor({ timeout: 4000 }).then(() => true, () => false)) {
    if (chooser || await changed(page)) return;
    throw new Error("neither a file window nor the media library opened");
  }
  await pick.click();
  await page.waitForTimeout(400);
}
const SAVES = "#lg-section-save,[data-insp-host-save],#tm-save";
const changed = async (page: Page): Promise<boolean> => (await Promise.all((await page.locator(SAVES).all()).map(b => b.isEnabled()))).includes(true);
/** An option that only opens a further field ("A theme colour", "An image", "Back to a chosen screen") stores nothing
 *  until that field is filled: its first theme colour, picture or screen is taken. */
async function fillOpened(page: Page, control: Control): Promise<void> {
  const next = control.id === "screen-settings/flow/back" ? { ...control, row: "screen-settings/flow/chosen-screen", options: undefined } : control;
  const now = await fieldsOf(page, next.row);
  if (typeof now === "string") return;
  for (const f of now.filter(f => !f.disabled && (f.kind === "select" || (f.kind === "button" && /^(choose|pick from|library)/i.test(f.label))))) {
    const role = f.choices.find(c => c.value === "accent") ?? f.choices.find(c => c.value);
    if (f.kind === "select" && !role) continue;
    await put(page, next, { name: "", field: f.i, value: role?.value, pressed: f.label, already: false }).catch(() => {});
    if (await changed(page)) return;
  }
}
/** A new entry of a list is saved only when it is filled in: every empty field gets a sample, every open choice its first. */
async function fillNewEntry(page: Page, control: Control): Promise<void> {
  for (let round = 0; round < 3; round++) {
    const now = await fieldsOf(page, control.row);
    if (typeof now === "string") return;
    const empty = now.filter(f => !f.disabled && f.value === "" && ["text", "number", "select"].includes(f.kind) && (f.kind !== "select" || f.choices.some(c => c.value)));
    if (!empty.length) return;
    for (const f of empty) {
      const value = f.kind === "select" ? f.choices.find(c => c.value)!.value : f.kind === "number" ? "2" : sampleText(f.label);
      await put(page, control, { name: "", field: f.i, value, pressed: f.label, already: false }).catch(() => {});
    }
  }
}

/** Drags the selected part's bottom edge on the canvas (40 px down), with the real pointer. */
async function dragBottomEdge(page: Page, by = 40): Promise<void> {
  // The Studio shows its preview; "Edit on canvas" brings the canvas with the handles.
  if (!await page.locator("#lg-studio-canvas-frame").isVisible()) await page.locator(".studio-preview-edit").evaluate((el: any) => el.click());
  await page.waitForTimeout(300);
  let hidden = false;
  for (let i = 0; i < 60; i++) {
    for (const frame of page.frames()) {
      const handle = frame.locator("[data-m04-height-handle]");
      if (!await handle.count()) continue;
      if (await handle.getAttribute("aria-valuenow") === "0") { // measured before the canvas was shown: a resize measures it again
        await frame.evaluate("dispatchEvent(new Event('resize'))");
        hidden = true;
        continue;
      }
      const y0 = (await handle.boundingBox())?.y;
      if (y0 === undefined) continue;
      // The canvas is longer than the phone drawn around it: scroll the phone until the handle is in its middle.
      await page.evaluate(y => {
        for (let el = document.querySelector("#lg-studio-canvas-frame").parentElement; el; el = el.parentElement) {
          if (!/auto|scroll/.test((globalThis as any).getComputedStyle(el).overflowY) || el.scrollHeight <= el.clientHeight) continue;
          const pane = el.getBoundingClientRect();
          el.scrollTop += y - (pane.top + Math.min(pane.height, 700) / 2);
          break;
        }
      }, y0);
      await page.waitForTimeout(200);
      const box = (await handle.boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + by / 2, { steps: 4 });
      await page.mouse.move(x, y + by, { steps: 4 });
      await page.mouse.up();
      return page.waitForTimeout(200);
    }
    await page.waitForTimeout(100);
  }
  throw new Error(hidden ? "the canvas puts the height handle in its corner: it measures a field that is not drawn" : "the canvas shows no handle on the part's bottom edge");
}

const SETTINGS: Readonly<Record<string, string>> = {
  popups: "/dyn/l7/settings?quote=", progress: "/dyn/l6/progress?quote=", flow: "/dyn/l12/flow?quote_id=",
};
const NEIGHBOUR = "q_oldside_next", ROW = "row_oldside";
/** What a control needs before the old editor shows or offers it, written into the starting record: stored paths of the
 *  part, the frame or the progress settings, `neighbour` = a plain text part right below it, `row` = both already side by side. */
interface Prep { set?: Obj; neighbour?: true; row?: true }
function prepOf(control: Control): Prep {
  if (/when-it-sits-in-a-row/.test(control.id)) return { neighbour: true, row: true };
  if (/side-by-side-with-the-next-part$/.test(control.id)) return { neighbour: true };
  const found = PREP.find(([ids]) => ids.test(control.id));
  return found ? { set: found[1] } : {};
}
const block = (type: string, more: Obj = {}): Obj => ({ "footer.blocks": [{ type, ...more }] });
const freeText = (type: string, more: Obj): Obj => ({ free_text: [{ id: "sample", slot: "below_section", align: "center", blocks: [{ type, ...more }] }] });
const steps = (more: Obj = {}) => ({ sections: { segments: [{ label: "Sample step", screens: [] }], hide_on: [], hide_unmapped: false, ...more } });
/** Filled from the sample runs: the controls that the fixture's own values hide, and what shows them. */
const PREP: readonly (readonly [RegExp, Obj])[] = [
  [/part-button\/animation\/pulse-period/, { "props.dyn.motion.loop": "pulse" }],
  [/part-reviews\/animation\/more-motion\/(time-for-one-full-round|slides-move)/, { "props.dyn.show_as": { mode: "slides", scroll_s: 30 } }],
  [/part-reviews\/animation\/more-motion\/slide-change-takes/, { "props.dyn.show_as": { mode: "slides", transition: "fade" } }],
  [/part-reviews\/animation\/seconds-per-slide/, { "props.dyn.show_as": { mode: "slides", autoplay_s: 5 } }],
  [/part-answer-toast\/style\/look-for-the-whole-funnel/, { "props.dyn.answer_toast": { corners: "rounded" } }],
  // The old route refuses the look of every legal note while this one also sticks to an edge ("stick isn't available").
  [/part-legal\/style\/look-for-the-whole-funnel/, { "props.dyn.stick": null }],
  [/part-card\/style\/text-colour-on-the-card/, { "props.dyn.card_colour.strength": "solid" }],
  [/part-slides\/animation\/time-for-one-full-round/, { "props.dyn.show_as": { mode: "slides", scroll_s: 30 } }],
  [/part-car\/style\/(picked-answer-looks|on-phones)/, { type: "ButtonAnswerGroup", "props.vehicle_asks": "year", "props.dyn.field_appearance": null }],
  [/^part-exit-offer\//, { "props.dyn.button_action": { do: "price_list", list: "sample" } }], // on the section's Continue button
  [/motion\/picked-answer-motion/, { button_style: {} }],
  [/extras\/own-tagline/, { "header.tagline_source": "own", "header.tagline": "Sample tagline" }],
  [/flow\/chosen-screen/, { back: "@section:part-headline" }],
  [/look\/count-this-screen/, steps()],
  [/disclosure\/entry-text/, { "disclosure.entries": [{ location: "bottom", text: "Sample disclosure", mode: "full" }] }],
  [/selected-block-link-row\/typed-links/, block("link_row", { links_source: "manual", links: [{ label: "Sample link", href: "/sample" }] })],
  [/selected-block-link-row\/picked-pages/, block("link_row", { links_source: "picked", picks: [] })],
  [/selected-block-link-row\//, block("link_row", { links_source: "site", links: [{ label: "Sample link", href: "/sample" }], picks: [{ page_type: "legal", slug: "sample", label: "Sample page" }] })],
  [/selected-block-text-[^/]*\/heading-level/, block("heading", { text: "Sample heading", level: 2 })],
  [/selected-block-text-/, block("about_paragraph", { text: "Sample paragraph" })],
  [/selected-block-logo\//, block("logo", { logo_source: "manual", logo_url: "https://example.com/sample.png", logo_alt: "Sample logo", logo_href: "/sample" })],
  [/footer\/social-links-for-this-funnel/, block("socials", { socials_source: "manual", socials: [] })],
  [/footer\/social-links-block-uses/, block("socials", { socials_source: "site" })],
  [/buttons\/show-this-button-when/, { cta_slots: [{ id: "sample", slot: "header_right", label: "Sample button", href: "/sample" }] }],
  [/free-text\/heading-level/, freeText("heading", { html: "Sample heading", level: 2 })],
  [/free-text\/list-style/, freeText("list", { items: ["Sample item"], style: "unordered" })],
  [/free-text\/block-type/, freeText("paragraph", { html: "Sample words", text: "Sample words", items: ["Sample item"], level: 2 })],
  [/free-text\/(?!free-text-blocks)/, freeText("paragraph", { html: "Sample paragraph" })],
  [/theme-progress\/style\/(segment-|step-labels)/, steps({ look: "segments" })],
  [/theme-progress\/style\/(hide-on-screens|step-look|count-the)/, steps()],
];

function setAt(record: Obj, path: string, value: unknown): void {
  const keys = path.split("."), last = keys.pop()!;
  let at = record;
  for (const key of keys) at = (isObj(at[key]) ? at[key] : at[key] = {}) as Obj;
  if (value === null) delete at[last]; else at[last] = value;
}

type Call = (method: string, path: string, body?: unknown) => Promise<Obj>;
interface Ids { base: string; quote: string; funnel: string; theme: string; sections: Record<string, string>; offers: Record<string, string>; count?: number }
interface Fixture { frame: Obj; theme: Obj; quote: Obj; funnel_theme: Obj; settings: Record<string, Obj>; screens: { entry: string; section: Obj }[] }

const nodesOf = (list: unknown): Obj[] => (Array.isArray(list) ? list : []).filter(isObj).flatMap(n => [n, ...nodesOf(n.children)]);
/** The section's own values and every part but `qid`, so a press that also moves a neighbour is seen. */
function sectionRecords(stored: Obj, qid: string | undefined): Record<string, unknown> {
  const nodes = nodesOf((stored.content_json as Obj | undefined)?.components);
  const inside = new Set(nodesOf(nodes.find(n => n.question_id === qid)?.children));
  const others = nodes.filter(n => n.question_id !== qid && !inside.has(n));
  const { dyn, display_mode, continue_mode, design_overrides, headline_text, subheadline_text } = stored;
  return {
    part: nodes.find(n => n.question_id === qid) ?? {},
    section: { ...isObj(dyn) ? { dyn } : {}, display_mode, continue_mode, design_overrides, headline_text, subheadline_text,
      content: Object.fromEntries(others.map(({ children, ...n }) => [String(n.question_id), { ...n,
        ...Array.isArray(children) ? { children: children.map(k => (k as Obj).question_id) } : {} }])) },
  };
}

/** The fixture's "@…" names as the ids of this copy. */
function fill<T>(ids: Ids, v: T): T {
  return (typeof v === "string"
    ? v.startsWith("@section:") ? ids.sections[v.slice(9)] : v.startsWith("@offer:") ? ids.offers[v.slice(7)]
      : v === "@theme" ? ids.theme : v === "@funnel" ? ids.funnel : v
    : Array.isArray(v) ? v.map(x => fill(ids, x)) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(ids, x)])) : v) as T;
}
/** A funnel of its own, with these screens. */
async function newFunnel(call: Call, ids: Ids, fixture: Fixture, engine: "classic" | "newer", screens: string[] = [], frame?: Obj) {
  const name = `Old side ${ids.count = (ids.count ?? 0) + 1} ${Date.now()}`;
  const made = await call("POST", "/quotes", { ...fixture.quote, quote_name: name, funnel_name: name });
  const [first] = made.funnels as { public_id: string; variants: { public_id: string }[] }[];
  const quote = String(made.public_id), funnel = first!.public_id;
  // Before the move: on the newer engine this save would turn mapped fields into looks, which then hide their old controls.
  if (frame) await call("PUT", `/funnels/${funnel}/frame`, { frame_config_json: frame });
  if (engine === "newer") {
    await call("POST", `/dyn/looks-move/${funnel}`, { token: (await call("GET", `/dyn/looks-move/${funnel}/compare`)).token });
  }
  if (screens.length) await call("PUT", `/variants/${first!.variants[0]!.public_id}`, { pages: screens.map((id, i) =>
    ({ name: `Screen ${i + 1}`, slots: [{ kind: "fixed", section_id: id }] })) });
  return { quote, funnel };
}

/** The fixture's section for this control. A pop-up is an exit offer only when its button applies a price list. */
function sectionBody(ids: Ids, fixture: Fixture, control: Control): Obj {
  const body = fill(ids, structuredClone(fixture.screens.find(s => s.entry === control.entry)!.section));
  if (control.entry === "part-exit-offer") {
    const button = nodesOf((body.content_json as Obj).components).find(n => n.type === "ContinueButton")!;
    for (const [path, value] of Object.entries(prepOf(control).set!)) setAt(button, path, value);
    if (/decline/.test(control.id)) ((body.content_json as Obj).components as Obj[]).push({ type: "ContinueButton", question_id: "q_oldside_decline", props: { label: "No thanks" } });
  }
  return body;
}
/** A part on its own unplaced copy of the fixture section (first rule in the header). */
function partPlace(call: Call, ids: Ids, fixture: Fixture, funnelToo: boolean): Place {
  const targets = new Map<string, string>();
  let section = "", qid: string | undefined, quote = ids.quote, funnel = ids.funnel;
  return {
    save: "#lg-section-save",
    async reset(control) {
      const body = sectionBody(ids, fixture, control), prep = prepOf(control), at = targets.get(control.entry);
      const next: Obj = { type: "TextBlock", question_id: NEIGHBOUR, props: { role: "body", text: "Sample words" } };
      // The account form is the whole section: its next part comes after the form's last one.
      if (prep.neighbour && control.entry === "part-create-account") ((body.content_json as Obj).components as Obj[]).push(next);
      else if (at && control.entry !== "part-exit-offer" && Object.keys(prep).length) {
        const list = (body.content_json as Obj).components as Obj[];
        const part = nodesOf(list).find(n => n.question_id === at)!;
        const siblings = [list, ...nodesOf(list).map(n => n.children as Obj[])].find(l => l?.includes(part))!;
        for (const [path, value] of Object.entries(prep.set ?? {})) setAt(part, path, value);
        // No car list is live on a local copy, and featured makes come from it: ask for the year, after a question for the make.
        if (part.type === "ButtonAnswerGroup" && control.entry === "part-car") {
          siblings.splice(siblings.indexOf(part), 0, { type: "DropdownQuestion", question_id: "q_oldside_make", internal_field: "field_oldside_make",
            answer_type: "enum", required: false, choices: part.choices, props: { choice_source: "vehicle", vehicle_asks: "make" } });
          setAt(part, "props.vehicle_make_field", "field_oldside_make");
        }
        if (prep.neighbour) {
          siblings.splice(siblings.indexOf(part) + 1, 0, next);
          if (prep.row) for (const n of [part, next]) setAt(n, "layout.row", ROW);
        }
      }
      if (funnelToo) {
        // A stored funnel look cannot be cleared again, so each press gets a funnel of its own.
        // The button's and the card's look go to the funnel's theme, where the newer engine would turn them into looks
        // (write-through): their funnel stays classic. The others are stored as part looks, which need the newer engine.
        ({ quote, funnel } = await newFunnel(call, ids, fixture, /^part-(button|card)$/.test(control.entry) ? "classic" : "newer"));
      }
      section = String((await call("POST", "/sections", body)).public_id);
      return `${ids.base}/admin/leadgen/sections/${section}/edit?quote_id=${quote}`;
    },
    async open(page, control) {
      await page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio?.select);
      const { entry } = control;
      // The Studio opens with a part already selected, so the panel alone does not say which part it edits.
      const shown = (part?: string) => page.evaluate(([id, part]) => !!document.querySelector(`[data-insp-entry="${id}"]`)?.checkVisibility()
        && (!part || (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id === part), [entry, part] as const);
      await page.locator("[data-outline-qid]").first().waitFor({ state: "attached" });
      const view = page.locator(`[data-outline-view="${entry}"]`).first();
      if (await view.count()) {
        qid = await view.getAttribute("data-outline-for") ?? undefined;
        await opened(page, entry, () => view.evaluate((el: any) => el.click()));
      } else {
        const stored = await call("GET", `/sections/${section}`);
        const all = nodesOf((stored.content_json as Obj).components).map(n => String(n.question_id));
        for (const id of targets.has(entry) ? [targets.get(entry)!] : all) {
          const row = page.locator(`[data-outline-qid="${id}"]`).first();
          if (!await row.count()) continue;
          for (let i = 0; i < (targets.has(entry) ? 60 : 6) && !await shown(id); i++) {
            if (i % 12 === 0) await row.evaluate((el: any) => el.click()); // a click before the Studio listens does nothing
            await page.waitForTimeout(50);
          }
          if (await shown(id)) { qid = id; break; }
        }
      }
      if (!await shown()) throw new Error(`the panel "${entry}" never opened`);
      if (qid) targets.set(entry, qid);
      await showTab(page, control);
    },
    async read() {
      const records = sectionRecords(await call("GET", `/sections/${section}`), qid);
      if (!funnelToo) return records;
      const looks = await call("GET", `/dyn/r6-m02/part-looks?quote=${quote}`), theme = await call("GET", `/funnels/${funnel}/theme?looks=1`);
      return { ...records, "quote-area:part_looks": (looks.funnels as Obj[])[0]!.looks,
        "funnel-theme": { ...theme.theme as Obj, ...theme.own as Obj, ...isObj(theme.looks) ? { looks: theme.looks } : {} } };
    },
  };
}

/** Pop-up and screen settings: the Studio on a funnel of its own, whose pop-up, progress and flow settings are the fixture's. */
function funnelPlace(call: Call, ids: Ids, fixture: Fixture): Place {
  let quote = "", section = "", entryOf = "", paywall = "";
  return {
    save: "#lg-section-save",
    names: () => ({ [section]: `@section:${entryOf}`, ...paywall && { [paywall]: "@section:part-checkout" } }),
    async reset(control) {
      const { entry, owner } = control, body = sectionBody(ids, fixture, control);
      const copy = String((await call("POST", "/sections", body)).public_id);
      const own = { ...ids, sections: { ...ids.sections, [entry]: copy } };
      const screens = ["part-headline", "part-text", "part-button", "part-timer", ...entry === "screen-settings" ? [entry] : []];
      // The exit offer's price rows edit the Checkout of the screen the pop-up opens on: a copy of its own.
      paywall = "";
      if (owner === "quote-area:p13-paywall-checkout") {
        paywall = String((await call("POST", "/sections", fill(ids, structuredClone(fixture.screens.find(s => s.entry === "part-checkout")!.section)))).public_id);
        own.sections["part-text"] = paywall; // the exit offer's rule opens it on this screen
      }
      ({ quote } = await newFunnel(call, ids, fixture, "newer", screens.map(s => own.sections[s]!)));
      for (const [area, path] of Object.entries(SETTINGS)) {
        const settings = fill(own, structuredClone(fixture.settings[area]!));
        if (area === "popups") settings.rules = (settings.rules as Obj[]).filter(r => r.popup === copy);
        if (area === "popups" && !(settings.rules as Obj[]).length) continue;
        if (area === "flow" && entry !== "screen-settings") continue;
        if (owner === `quote-area:${area}` && entry !== "part-exit-offer") for (const [path, value] of Object.entries(prepOf(control).set ?? {})) {
          setAt(area === "flow" ? (settings.screens as Obj[])[0]! : settings, path, fill(own, structuredClone(value)));
        }
        for (const step of nodesOfSteps(settings)) if (!(step.screens as string[]).length) step.screens = [copy];
        await call("PUT", path + quote, settings);
      }
      section = copy; entryOf = entry;
      return `${ids.base}/admin/leadgen/sections/${copy}/edit?quote_id=${quote}`;
    },
    async open(page, control) {
      const { entry } = control;
      await page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio?.select);
      const button = page.locator(entry === "screen-settings" ? `[data-insp-screen="${entry}"]` : `[data-outline-view="${entry}"]`).first();
      await button.waitFor({ state: "attached" });
      await opened(page, entry, () => button.evaluate((el: any) => el.click()));
      await showTab(page, control);
    },
    async read() {
      const areas = await Promise.all(Object.entries(SETTINGS).map(async ([area, path]) => {
        const got = await call("GET", path + quote);
        return [`quote-area:${area}`, area === "popups" ? { rules: byId(got.rules) } : isObj(got.settings) ? { ...got.settings, screens: byId(got.settings.screens, "section") } : {}];
      }));
      const others = await Promise.all(["part-text", "part-headline"].map(async s => [s, (await call("GET", `/sections/${ids.sections[s]}`)).content_json]));
      return { ...sectionRecords(await call("GET", `/sections/${section}`), undefined), ...Object.fromEntries(areas), "other-sections": Object.fromEntries(others),
        ...paywall && { "checkout-screen": sectionRecords(await call("GET", `/sections/${paywall}`), undefined).section } };
    },
  };
}
/** A list as an object by its items' own id, so one changed field of one item is one difference. */
function byId(list: unknown, key = "id"): unknown {
  return Array.isArray(list) && list.length && list.every(x => isObj(x) && typeof x[key] === "string")
    ? Object.fromEntries(list.map(x => [x[key] as string, x])) : list;
}

const nodesOfSteps = (settings: Obj): Obj[] => (settings.sections as { segments?: Obj[] } | undefined)?.segments ?? [];

/** The page settings of a funnel: its editor on a classic funnel of its own (on the newer engine a frame save moves
 *  mapped fields into looks), or, for the progress settings, which a classic funnel cannot store, on a newer one. */
function framePlace(call: Call, ids: Ids, fixture: Fixture): Place {
  let quote = "", funnel = "", plain: string[] = [];
  return {
    save: "[data-insp-host-save]",
    async reset(control) {
      const { owner, entry } = control, progress = owner.startsWith("quote-area:");
      if (!plain.length) for (const n of [1, 2]) {
        plain.push(String((await call("POST", "/sections", { section_name: `Old side plain ${n}`, activity: "Sample", vertical: "Sample", headline_text: "Sample headline",
          status: "active", continue_mode: "button", content_json: { components: [{ type: "QuestionHeadline", question_id: `q_plain_${n}`, bind: "section_headline" },
            { type: "ContinueButton", question_id: `q_plain_next_${n}`, props: { label: "Next" } }] } })).public_id));
      }
      const frame = fill(ids, structuredClone(fixture.frame)), settings = fill(ids, structuredClone(fixture.settings.progress!));
      for (const [path, value] of Object.entries(prepOf(control).set ?? {})) setAt(progress ? settings : frame, path, structuredClone(value));
      for (const step of nodesOfSteps(settings)) if (!(step.screens as string[]).length) step.screens = [plain[0]];
      ({ quote, funnel } = await newFunnel(call, ids, fixture, progress ? "newer" : "classic", plain, frame));
      if (progress) await call("PUT", SETTINGS.progress + quote, settings);
      return `${ids.base}/admin/leadgen/quotes/${quote}/edit?tab=templates&screen=${entry}`;
    },
    async open(page, control) {
      await page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.screens?.open);
      await page.locator('.lg-qtab[data-tab="templates"]').first().evaluate((el: any) => el.click());
      await opened(page, control.entry, () => page.locator(`[data-insp-screen="${control.entry}"]`).first().evaluate((el: any) => el.click()));
      await showTab(page, control);
    },
    async read() {
      const progress = await call("GET", SETTINGS.progress + quote), theme = await call("GET", `/funnels/${funnel}/theme?looks=1`);
      return { frame: (await call("GET", `/funnels/${funnel}/frame`)).frame_config, "quote-area:progress": progress.settings ?? {},
        "funnel-theme": { ...theme.own as Obj, ...isObj(theme.looks) ? { looks: theme.looks } : {} } };
    },
  };
}

/** The saved theme: the Themes page on a theme of its own that no funnel uses. */
function themePlace(call: Call, ids: Ids, fixture: Fixture): Place {
  let theme = "";
  return {
    save: "[data-insp-host-save],#tm-save",
    async reset(control) {
      const { entry } = control, start = structuredClone(fixture.theme);
      for (const [path, value] of Object.entries(prepOf(control).set ?? {})) setAt(start, path, value);
      theme = String(((await call("POST", "/themes", { ...start, name: `Old side ${ids.count = (ids.count ?? 0) + 1} ${Date.now()}` })).item as Obj).id);
      return `${ids.base}/admin/leadgen/themes?theme=${theme}&screen=${entry}`;
    },
    async open(page, control) {
      await page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.screens?.open);
      await opened(page, control.entry, () => page.locator(`[data-insp-screen="${control.entry}"]`).first().evaluate((el: any) => el.click()));
      await showTab(page, control);
    },
    async read() {
      const { updated_at, ...item } = (await call("GET", `/themes/${theme}`)).item as Obj;
      return { theme: item };
    },
  };
}
/** Presses until the entry's panel is on screen: a press before the page listens does nothing. */
async function opened(page: Page, entry: string, press: () => Promise<unknown>): Promise<void> {
  for (let i = 0; i < 80; i++) {
    if (i % 16 === 0) await press();
    await page.waitForTimeout(50);
    if (await page.evaluate(id => !!document.querySelector(`[data-insp-entry="${id}"]`)?.checkVisibility(), entry)) return;
  }
  throw new Error(`the panel "${entry}" never opened`);
}

function placeOf(call: Call, ids: Ids, fixture: Fixture, c: Control): Place {
  if (/^(part-popup|screen-settings)\/(?!style\/look-for-the-whole-funnel$)|^part-exit-offer\//.test(c.id)) return funnelPlace(call, ids, fixture);
  if (/^theme-(header|progress|frame)\//.test(c.id)) return framePlace(call, ids, fixture);
  if (/^(theme-|part-defaults\/)/.test(c.id)) return themePlace(call, ids, fixture);
  return partPlace(call, ids, fixture, /look-for-the-whole-funnel$/.test(c.id));
}

/** Opens the control's tab and every folded group above it. */
async function showTab(page: Page, { row: id, entry }: Control): Promise<void> {
  const tab = await page.evaluate(id => document.querySelector(`[data-insp-control="${id}"]`)?.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"), id);
  const button = page.locator(`[data-insp-entry="${entry}"] [data-insp-tab-btn="${tab}"]`).first();
  if (tab && await button.count()) await button.evaluate((el: any) => el.click());
  await page.evaluate(id => {
    for (let el: any = document.querySelector(`[data-insp-control="${id}"]`); el; el = el.parentElement) if (el.tagName === "DETAILS") el.open = true;
    document.querySelector(`[data-insp-control="${id}"]`)?.scrollIntoView({ block: "center" });
  }, id);
  await page.waitForTimeout(150);
}

/** Opens a page; the local copy restarts itself now and then, so a refused connection is tried again for a minute. */
async function visit(page: Page, url: string): Promise<void> {
  for (let i = 0; ; i++) {
    try { await page.goto(url, { waitUntil: "load", timeout: 25000 }); return; } catch (e) {
      if (i === 30 || !/ERR_(CONNECTION|EMPTY|SOCKET)|interrupted by another navigation|Timeout/.test(String(e))) throw e;
      await page.waitForTimeout(2000);
    }
  }
}

interface Out {
  captures: Record<string, Capture>;
  requests: Record<string, Record<string, unknown>>;
  problems: { control: string; option?: string; why: string }[];
}

/** Ids that differ per run, as names: a section "@section:<entry>" (as in the fixture), a new row, a new picture. */
function neutral(stored: OldWrite[], names: Record<string, string>): OldWrite[] {
  return JSON.parse(JSON.stringify(stored).replace(/lgs_[0-9A-Z]{26}/g, id => names[id] ?? "@section:other")
    .replace(/"row_[a-z0-9]{6,}_[a-z0-9]+"/g, '"<new row id>"').replace(/\d{4}\/\d\d\/\d\d\/[0-9a-f-]{36}\.\w+/g, "<media key>")
    .replace(/q_[a-z0-9]{8}_[a-z0-9]{4}\b/g, "<new part id>")) as OldWrite[];
}

async function drive(context: BrowserContext, place: Place, control: Control, out: Out, known: Record<string, string>, one: string | undefined, list: boolean): Promise<void> {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("dialog", d => void d.accept().catch(() => {}));
  const watch = watchWrites(page);
  const fail = (why: unknown, option?: string) =>
    out.problems.push({ control: control.id, option, why: (why instanceof Error ? why.message.split("\n")[0]! : String(why)).slice(0, 500) });
  const load = async (url: string): Promise<Field[]> => {
    await visit(page, url);
    await place.open(page, control);
    // A row can be drawn before its record has been read (a quote's settings, the funnel list): wait until two readings
    // in a row are the same and something in it can be used, at most 12 seconds.
    let shown: Field[] | string = "", last = "";
    for (let i = 0; i < 48; i++) {
      if (i % 16 === 8 && typeof shown === "string") await place.open(page, control); // the page may have opened its own first screen since
      shown = await fieldsOf(page, control.row);
      const text = JSON.stringify(shown);
      if (typeof shown !== "string" && text === last && (control.readonly || shown.some(f => !f.disabled))) break;
      last = text;
      await page.waitForTimeout(i < 2 ? 100 : 250);
    }
    if (typeof shown === "string") throw new Error(shown);
    return shown;
  };
  const save = async (): Promise<Write[]> => {
    await watch.settle(/look-for-the-whole-funnel$/.test(control.id) ? 1500 : 100);
    if (await page.locator(place.save).isEnabled()) {
      const before = watch.take();
      await page.locator(place.save).evaluate((el: any) => el.click());
      await watch.settle(4000);
      const sent = watch.take();
      if (!sent.length) throw new Error(`Save sent nothing: ${await page.locator("#lg-section-error:visible,[data-insp-host-status]:visible,.lg-insp-error:visible").allInnerTexts()}`);
      before.push(...sent);
      return check(before);
    }
    return check(watch.take());
  };
  const check = (writes: Write[]): Write[] => {
    const bad = writes.find(w => !w.status || w.status > 299);
    if (bad) throw new Error(`${bad.method} ${bad.path.replace(/^.*\/admin\//, "")} was refused (${bad.status}): ${bad.reply}`);
    return writes;
  };
  try {
    if (Object.keys(prepOf(control)).length) { // the starting part is changed at the node the panel opens: find it first
      await visit(page, await place.reset(control));
      await place.open(page, control);
    }
    let url = await place.reset(control), fields = await load(url), fresh = true;
    if (control.readonly) {
      const before = await place.read(), live = fields.filter(f => !f.disabled && f.kind !== "button");
      const sent = await save();
      if (live.length || sent.length || !isDeepStrictEqual(before, await place.read())) fail("read-only, but the row can be filled in or a save wrote something");
      else {
        out.captures[control.id] = { "read-only": [] };
        out.requests[control.id] = { "read-only": { shows: await page.locator(`[data-insp-control="${control.row}"]`).innerText() } };
      }
      return;
    }
    const { samples, lost } = samplesOf(control, fields);
    for (const option of lost) fail("the old editor shows nothing to press for this option", option);
    if (list) { out.requests[control.id] = Object.fromEntries(samples.map(s => [s.name, { pressed: s.pressed, already: s.already }])); return; }
    if (!samples.length) fail("nothing in this row can be pressed or filled in");
    const find = (name: string) => {
      const s = samplesOf(control, fields).samples.find(x => x.name === name);
      if (!s) throw new Error("the row no longer offers this value");
      return s;
    };
    const again = async () => { if (!fresh) { url = await place.reset(control); fields = await load(url); } fresh = false; };
    const press = async (s: Sample) => {
      const before = await place.read();
      await put(page, control, s);
      if (!await changed(page) && ["button", "radio"].includes(fields.find(f => f.i === s.field)!.kind)
        && control.options?.some(o => o.label === s.name)) await fillOpened(page, control);
      const writes = await save(), after = await place.read();
      return { writes, stored: Object.keys(after).flatMap(owner => changes(before[owner], after[owner]).map(c => ({ owner, ...c }))) };
    };
    const once = async (name: string) => {
      await again();
      const s = find(name);
      const kindOf = (x: Sample) => fields.find(f => f.i === x.field)!;
      if (!s.already && !kindOf(s).disabled) return { pressed: s.pressed, ...await press(s) };
      // Second rule in the header: another value first, then back to this one. A step back that only removes what the
      // other value added says little, so up to three other values are tried until this one writes a value of its own.
      // A value that is switched off can need another one first too ("Take it out of the card" needs the card).
      const others = samplesOf(control, fields).samples.filter(x => !x.already && !kindOf(x).disabled
        && (x.field === s.field || (kindOf(x).kind === kindOf(s).kind && ["button", "radio"].includes(kindOf(s).kind))));
      const of = kindOf(s), choice = of.kind === "select" ? of.choices.find(c => c.value && c.value !== of.value) : undefined;
      if (!others.length && choice) others.push({ name: choice.text, field: s.field, value: choice.value, pressed: choice.text, already: false });
      const tries = others.slice(0, 3);
      if (s.already && of.kind === "button") tries.push(s); // a button of its own can be an on/off switch: off first, then on again
      if (!tries.length) throw new Error(s.already ? "this value is already set and the row offers no other to leave it" : "this value is switched off and the row offers no other");
      let best: Awaited<ReturnType<typeof press>> & { pressed: string; saved_first: string } | undefined, why: unknown;
      for (const other of tries) {
        if (other === s && best) break;
        const first = other.name;
        await again();
        try {
          await put(page, control, other);
          await save();
          fields = await load(url);
          const back = find(name);
          if (back.already) throw new Error(`"${first}" was saved first, and the row still shows this value as set`);
          const got = { pressed: back.pressed, saved_first: first, ...await press(back) };
          best ??= got;
          if (got.stored.some(w => w.value !== null)) { best = got; break; }
        } catch (e) { why ??= e; watch.take(); }
      }
      if (!best) throw why;
      return best;
    };
    for (const { name } of samples) {
      if (one !== undefined && name !== one) continue;
      // Two more tries for a page that was still loading or a copy that was restarting; what fails three times is reported.
      const again3 = async () => { watch.take(); await page.waitForTimeout(1500); return once(name); };
      const got = await once(name).catch(again3).catch(again3).catch(e => { watch.take(); fail(e, name); });
      if (!got) continue;
      const { stored, writes, ...how } = got;
      (out.captures[control.id] ??= {})[name] = neutral(stored, { ...known, ...place.names?.() });
      (out.requests[control.id] ??= {})[name] = { ...how, ...TOUCH[control.id]?.[name] && { also: TOUCH[control.id]![name] }, writes: writes.map(({ method, path, body }) => ({ method, path, body })) };
    }
  } catch (e) { fail(e); } finally { await page.close(); }
}

/** The rows this helper drives: every row of look/map whose binding is not a plain field (MapRow), with its control. */
async function controlsToDrive(): Promise<Control[]> {
  await import("../../src/admin/leadgen/inspector/binder");
  const { inspectorBootstrapJson } = await import("../../src/admin/leadgen/inspector/engine");
  type Bound = { owner?: string; covers?: string[]; config?: { sameField?: string[] } };
  const { bindings } = JSON.parse(inspectorBootstrapJson()) as { bindings: Record<string, Bound> };
  const owners = new Map(Object.entries(bindings).flatMap(([id, b]) => [id, ...b.covers ?? []].map(c => [c, b.owner ?? "part"] as const)));
  const drawnBy = new Map(Object.entries(bindings).flatMap(([id, b]) => (b.config?.sameField ?? []).map(same => [same, id] as const)));
  const { CATALOGUE } = await import("../../src/admin/leadgen/inspector/catalogue.generated");
  const { MAP_ROWS } = await import("../../src/public/leadgen/look/map/index");
  type Item = { id: string; t: string; unit?: string; options?: { label: string }[]; items?: readonly Item[] };
  const all = new Map<string, Item>();
  const walk = (list: readonly Item[]): void => { for (const c of list) if (c.t === "group") walk(c.items ?? []); else all.set(c.id, c); };
  for (const entry of CATALOGUE) walk(entry.controls as unknown as readonly Item[]);
  // One plain field too: the page itself fills its list of sizes, so the binding names no values.
  return MAP_ROWS.filter(r => r.binding?.kind !== "scalar" || r.control === "theme-fonts/sizes/heading-size-exact").map(r => {
    const c = all.get(r.control);
    if (!c) throw new Error(`${r.control} is not in the catalogue`);
    return { id: c.id, entry: r.entry, t: c.t, unit: c.unit, options: c.options, readonly: r.binding?.kind === "readonly", owner: owners.get(c.id) ?? "part",
      row: drawnBy.get(c.id) ?? c.id };
  });
}

async function main(argv: string[]): Promise<void> {
  const arg = (name: string, fallback?: string): string => {
    const at = argv.indexOf(`--${name}`), value = at < 0 ? fallback : argv[at + 1];
    if (!value) throw new Error("usage: dyn-look-p05-oldside.ts --base http://127.0.0.1:<port> --ids <json> --out <json> [--only <regex>] [--option <name>] [--list] [--pages 4]");
    return value;
  };
  const base = arg("base").replace(/\/$/, ""), out = arg("out"), one = argv.includes("--option") ? arg("option") : undefined, list = argv.includes("--list");
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error("refused: only a local copy (http://127.0.0.1:<port>)");
  const ids = { ...JSON.parse(readFileSync(arg("ids"), "utf8")) as Ids, base };
  const fixture = JSON.parse(readFileSync(arg("fixture", "test/fixtures/dyn-look-p05-allparts.json"), "utf8")) as Fixture;
  const call: Call = async (method, path, body) => {
    const send = () => fetch(`${base}/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body) });
    // The local copy restarts itself now and then (no answer, or "Network connection lost"): wait for it, at most a minute.
    let res = await send().catch(() => null);
    for (let i = 0; i < 30 && (!res || res.status === 500); i++) { await new Promise(done => setTimeout(done, 2000)); res = await send().catch(() => null); }
    if (!res) throw new Error(`${method} ${path}: the local copy does not answer`);
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} was refused (${res.status}): ${text.slice(0, 400)}`);
    return JSON.parse(text) as Obj;
  };
  const known = Object.fromEntries(Object.entries(ids.sections).map(([entry, id]) => [id, `@section:${entry}`]));
  const only = new RegExp(arg("only", "."));
  const todo = (await controlsToDrive()).filter(c => only.test(c.id));
  const result: Out = { captures: {}, requests: {}, problems: [] };
  const write = () => {
    const sorted = <T>(o: Record<string, T>) => Object.fromEntries(todo.filter(c => o[c.id]).map(c => [c.id, o[c.id]]));
    for (const [name, data] of [[out, sorted(result.captures)], [out.replace(/\.json$/, "-requests.json"), sorted(result.requests)],
      [out.replace(/\.json$/, "-problems.json"), result.problems]] as const) {
      writeFileSync(`${name}.part`, JSON.stringify(data, null, 1) + "\n");
      renameSync(`${name}.part`, name);
    }
  };
  // One picture for the media library, so "Pick from the library" has something to pick.
  const picture = new FormData();
  picture.append("file", new Blob([PICTURE], { type: "image/png" }), "sample.png");
  if (!list) await fetch(`${base}/api/admin/media/upload`, { method: "POST", body: picture });
  const browser = await chromium.launch(), started = Date.now(), total = todo.length;
  const left = [...todo];
  const work = async () => {
    // A context of its own per worker: what one part's panel remembers never reaches another's.
    const context = await browser.newContext({ viewport: { width: 1440, height: 1400 } });
    await context.addInitScript("globalThis.__name = f => f"); // tsx wraps the page code's inner functions in __name()
    await context.route("**/*", r => new URL(r.request().url()).origin === base || r.request().url().startsWith("data:") ? r.continue() : r.abort());
    for (let c = left.shift(); c; c = left.shift()) {
      await drive(context, placeOf(call, ids, fixture, c), c, result, known, one, list);
      write();
      console.log(`${total - left.length}/${total} ${Math.round((Date.now() - started) / 1000)} s ${c.id}: ${Object.keys(result.captures[c.id] ?? {}).length} captured, ${result.problems.filter(p => p.control === c.id).length} not`);
    }
    await context.close();
  };
  await Promise.all(Array.from({ length: Number(arg("pages", "4")) }, work));
  await browser.close();
  const count = Object.values(result.captures).reduce((n, c) => n + Object.keys(c).length, 0);
  console.log(`${Object.keys(result.captures).length} of ${total} controls, ${count} values captured; ${result.problems.length} problems; ${out} sha256 ${createHash("sha256").update(readFileSync(out)).digest("hex").slice(0, 12)}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv.slice(2));
