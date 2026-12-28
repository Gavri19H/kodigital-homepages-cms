import type { Locator, Page } from "playwright";
import { print, saveButton, type Width } from "./dyn-t244-offer";
import { look, openLead, reload, write, type Lead } from "./dyn-t270";
import { settle } from "./dyn-t270-pieces";

// T299.1: a value picked under + Value lands in the visible Click link of a stored lead offer (its own page, tab Card).
// openOffer(390) = a fresh offer as the order's set-up says, Card open, nothing touched. Then cursor(o, from, to), pick(o, "UTM source"), save(o), links(o).
export const LINK = "https://partner.example.com/c?cid={click_id}", BACKUP = "https://partner.example.com/backup", OTHER = "https://partner.example.com/other";
const API = "/api/admin/leadgen/offers", STOP = 5_000, ANSWER = 12_000, QUIET = 1_500;
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const q = (value: unknown) => JSON.stringify(value);
type Leaf = [path: string, value: unknown];

export interface Offer {
  l: Lead; page: Page; width: Width;
  /** The names of both links in the server's answer. */ linkKey: string; backupKey: string;
  /** Writes before the trial. */ from: number;
  /** The server's answers to the writes of the page. */ replies: number[];
}
export interface Seen { text: string; start: number; end: number; focus: boolean; open: number; save: boolean; backup: string }

const field = (page: Page, name: string) => page.getByLabel(new RegExp(`^\\s*${name}`, "i")).and(page.locator("textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden])")).filter({ visible: true }).first();
/** The visible Click link. */ export const BOX = (o: { page: Page }) => field(o.page, "Click link");
export const backupBox = (o: { page: Page }) => field(o.page, "Backup click link");
const SAVE = (page: Page) => saveButton(page).first();
const entry = (page: Page, name: string) => page.locator("button:visible, [role=option]:visible, [role=menuitem]:visible").filter({ hasText: new RegExp(`^\\s*${name}(?![\\w-])`) });
const listOpen = async (page: Page) => await entry(page, "UTM source").count() + await entry(page, "Sub ID 1").count();
const buttons = async (page: Page) => (await page.locator("button:visible").allInnerTexts()).map(t => t.replace(/\s+/g, " ").trim()).join(" | ").slice(0, 1200);
async function there(it: Locator, what: string, page: Page) {
  await it.waitFor({ timeout: STOP }).catch(async () => { throw new Error(`STEP: ${what} isn't on the page. Buttons: ${await buttons(page)}. Boxes: ${q(await page.evaluate(`[...document.querySelectorAll('input,textarea')].filter(e=>e.checkVisibility()).map(e=>e.type+' '+(e.getAttribute('aria-label')||e.labels?.[0]?.textContent||'').trim().slice(0,40))`)).slice(0, 1500)}`); });
}

function leaves(value: unknown, path = ""): Leaf[] {
  if (value === null || typeof value !== "object") return [[path, value]];
  return Object.entries(value).flatMap(([key, one]) => leaves(one, path + "/" + key));
}
/** Everything the server has of the offer. */
export async function onServer(o: { l: Lead }): Promise<Leaf[]> {
  const said = await o.l.page.evaluate(`fetch(${q(`${API}/${o.l.id}`)}, { cache: "no-store" }).then(async r => (r.ok ? "" : "!" + r.status + " ") + await r.text())`) as string;
  if (said.startsWith("!")) throw new Error("STEP: the stored offer answers " + said.slice(0, 300));
  return leaves(JSON.parse(said));
}
/** STORED: both links as the server has them now. */
export async function links(o: Offer): Promise<{ link: unknown; backup: unknown }> {
  const all = await onServer(o), at = (key: string) => all.find(([path]) => path.endsWith("/" + key))?.[1];
  return { link: at(o.linkKey), backup: at(o.backupKey) };
}

export async function filled(o: { page: Page }) { for (const end = Date.now() + STOP; !await BOX(o).inputValue() && Date.now() < end;) await nap(50); }
/** Presses SAVE and waits for the answers and a quiet moment; "" or why it can't be pressed. */
export async function save(o: { page: Page; l: Lead }): Promise<string> {
  const { page, l } = o, before = l.sent.length;
  if (!await pressable(page)) return "SAVE can't be pressed";
  await SAVE(page).click();
  for (const end = Date.now() + STOP; l.sent.length === before && Date.now() < end;) await nap(50);
  for (const end = Date.now() + ANSWER; l.answered < l.sent.length && Date.now() < end;) await nap(50);
  await nap(QUIET);
  await settle(page);
  return "";
}
const pressable = (page: Page) => SAVE(page).evaluate((e: any) => !e.disabled && e.getAttribute("aria-disabled") !== "true") as Promise<boolean>;

/** A fresh stored offer with both links typed into the page and saved; the page anew, nothing touched. */
export async function openOffer(width: Width): Promise<Offer> {
  const l = await openLead(width), { page } = l;
  try {
    await there(BOX({ page }), "Click link", page);
    await there(backupBox({ page }), "Backup click link", page);
    await BOX({ page }).fill(LINK);
    await backupBox({ page }).fill(BACKUP);
    const no = await save({ page, l }), all = await onServer({ l });
    const key = (value: string) => all.find(([, v]) => v === value)?.[0].split("/").pop() ?? "";
    const o: Offer = { l, page, width, linkKey: key(LINK), backupKey: key(BACKUP), from: 0, replies: [] };
    if (no || !o.linkKey || !o.backupKey) throw new Error(`SET-UP: the links aren't stored: ${no} ${q(all.filter(([, v]) => /^https?:/.test(String(v))))}`);
    page.on("response", r => { if (r.request().method() !== "GET" && new URL(r.url()).pathname === `${API}/${l.id}`) o.replies.push(r.status()); });
    await again(o);
    const s = await seen(o);
    print(`T299 | set-up | ${width} | ${l.id} | names ${o.linkKey}, ${o.backupKey} | ${q(s)} | stored ${q(await links(o))}`);
    if (s.text !== LINK || s.backup !== BACKUP || s.open || s.focus) throw new Error("SET-UP: not the untouched page: " + q(s));
    o.from = l.sent.length;
    return o;
  } catch (error) { await l.close(); throw error; }
}
/** The page anew, Card open. */
export async function again(o: Offer) { await reload(o.l); await filled(o); }

/** The cursor in BOX, or the marked text from..to. */
export async function cursor(o: Offer, from: number, to = from) { await BOX(o).evaluate((e: any, [a, b]: number[]) => { e.focus(); e.setSelectionRange(a, b); }, [from, to]); }
/** Types over all of BOX on the keyboard. */
export async function typeAll(o: Offer, text: string) { await BOX(o).click(); await o.page.keyboard.press("ControlOrMeta+A"); await o.page.keyboard.type(text); }
/** PICK: + Value, then the named value in the list. */
export async function pick(o: Offer, name: string) {
  const { page } = o, before = await BOX(o).inputValue(), plus = page.locator("button:visible").filter({ hasText: /^\s*\+\s*Value(?![a-z])/i }).first();
  await there(plus, "+ Value", page);
  await plus.click();
  await there(entry(page, name).first(), `the value ${name} in the list`, page);
  await entry(page, name).first().click();
  for (const end = Date.now() + QUIET; Date.now() < end && (await BOX(o).inputValue() === before || await listOpen(page));) await nap(50);
  await settle(page);
}
export async function seen(o: Offer): Promise<Seen> {
  const box = await BOX(o).evaluate((e: any) => ({ text: e.value as string, start: e.selectionStart as number, end: e.selectionEnd as number, focus: e.ownerDocument.activeElement === e }));
  return { ...box, open: await listOpen(o.page), save: await pressable(o.page), backup: await backupBox(o).inputValue() };
}
/** Brings the page by hand to what a right pick leaves, so that the later steps can be tried on a version where the pick fails. */
export async function byHand(o: Offer, text: string, at = text.length) { await again(o); await BOX(o).fill(text); await cursor(o, at); await settle(o.page); }

export interface Want { text: string; at: number; value: string; before: string }
export function textFault(now: string, w: Want): string[] {
  if (now === w.text) return [];
  const why = now === w.before ? "the value isn't in BOX" : now === w.value + w.before ? "the value stands at the front of the text" : now === w.text.replace(w.value, w.value + w.value) ? "the value was put in twice" : "BOX has another text";
  return [`${why}: BOX ${q(now)}, wanted ${q(w.text)}`];
}
export function pickFaults(s: Seen, w: Want): string[] {
  const bad = textFault(s.text, w);
  if (s.open) bad.push("the list is still open");
  if (!s.save) bad.push("SAVE can't be pressed after the pick");
  if (!s.focus) bad.push("the cursor isn't in BOX after the pick");
  else if (s.start !== w.at || s.end !== w.at) bad.push(`the cursor stands at ${s.start}..${s.end}, wanted ${w.at}`);
  if (s.backup !== BACKUP) bad.push(`Backup click link changed on the page: ${q(s.backup)}`);
  return bad;
}
/** The server after a SAVE that should have worked (count 1), or after none (count 0, text LINK). */
export async function storedFaults(o: Offer, text: string, count = 1): Promise<string[]> {
  const bad: string[] = [], have = await links(o), n = o.l.sent.length - o.from;
  if (n !== count) bad.push(`${n} writes, wanted ${count}`);
  if (have.link !== text) bad.push(have.link === LINK ? `STORED is still the old link, wanted ${q(text)}` : `STORED is ${q(have.link)}, wanted ${q(text)}`);
  if (have.backup !== BACKUP) bad.push(`Backup click link changed on the server: ${q(have.backup)}`);
  return bad;
}
/** What stands at SAVE as a refusal; "" = nothing. */
export async function refusal(o: Offer): Promise<string> {
  const now = await look(o.l, ""), status = typeof now.status === "string" ? now.status : q(now.status);
  return now.red.length ? now.red.join(" / ") : /could not|couldn|must|error|refus|not saved/i.test(status) ? status : "";
}
export async function refusedFaults(o: Offer, keeps: string): Promise<string[]> {
  const s = await seen(o), have = await links(o), said = await refusal(o), bad: string[] = [];
  if (!said) bad.push("no refusal stands at SAVE");
  if (o.replies.some(code => code < 400)) bad.push(`the server took the write: ${q(o.replies)}`);
  if (have.link !== LINK) bad.push(`STORED changed by a refused SAVE: ${q(have.link)}`);
  if (have.backup !== BACKUP || s.backup !== BACKUP) bad.push(`Backup click link changed: ${q([have.backup, s.backup])}`);
  if (s.text !== keeps) bad.push(s.text ? `BOX has another text after the refusal: ${q(s.text)}` : "BOX was emptied by the refusal");
  if (!s.save) bad.push("SAVE can't be pressed after the refusal");
  return bad;
}

/** Puts a fault in, reads with the trial's own eyes, takes it out. [] = heard, and clean before and after. */
export async function plant(o: Offer, name: string, words: string, read: () => Promise<string[]>, put: () => Promise<unknown>, out: () => Promise<unknown>): Promise<string[]> {
  const before = await read();
  await put(); const heard = await read();
  await out(); const after = await read();
  const ok = !before.length && !after.length && heard.some(one => one.includes(words));
  print(`T299 | plant ${name} | ${o.width} | ${ok ? "HEARD" : "NOT HEARD"} | ${q(heard)} | before ${q(before)} | after ${q(after)}`);
  return ok ? [] : [`planted fault not heard: ${name}: ${q({ before, heard, after })}`];
}
/** The three faults of a finished SAVE: written twice, the old link, another Backup click link. */
export async function storedPlants(o: Offer, text: string): Promise<string[]> {
  const read = () => storedFaults(o, text), clean = (body: Record<string, unknown>) => async () => { await write(o.l, body); o.from = o.l.sent.length - 1; };
  const good = { [o.linkKey]: text, [o.backupKey]: BACKUP };
  return [
    ...await plant(o, "two writes", "2 writes", read, () => write(o.l, good), clean(good)),
    ...await plant(o, "STORED still the old link", "STORED is still the old link", read, () => write(o.l, { [o.linkKey]: LINK }), clean(good)),
    ...await plant(o, "Backup click link changed, server", "Backup click link changed on the server", read, () => write(o.l, { [o.backupKey]: OTHER }), clean(good)),
  ];
}

const CHOICE = (page: Page) => page.getByText(/^\s*Sends the lead, fixed price/).filter({ visible: true }).first();
export async function choose(o: Offer) { await there(CHOICE(o.page), "the choice Sends the lead, fixed price", o.page); await CHOICE(o.page).click(); await settle(o.page); }
/** "true", "false", or what stands there if it is no radio button. */
export const chosen = async (o: Offer): Promise<string> => { await there(CHOICE(o.page), "the choice Sends the lead, fixed price", o.page); return CHOICE(o.page).evaluate((e: any) => {
  const label = e.closest("label"), input = label?.control ?? label?.querySelector("input"), role = e.closest("[aria-checked],[aria-pressed]");
  return input ? String(input.checked) : role ? role.getAttribute("aria-checked") ?? role.getAttribute("aria-pressed") : "unknown: " + (e.parentElement ?? e).outerHTML.slice(0, 400);
}); };
