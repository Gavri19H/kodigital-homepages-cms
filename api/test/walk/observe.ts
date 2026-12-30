import type { Page, Locator, Request } from "playwright";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import type { Span } from "./timing";
import { cleanPath, labels, subjects, urls, type Part, type Walk } from "./server";

export const canvas = "#lg-studio-canvas-frame";
export const playing = ".studio-play-surface iframe";
export function surface(page: Page) {
  if (page.url().startsWith(urls.visitor)) return page;
  if (page.url().startsWith(urls.developer)) {
    return page.frameLocator(playing).first().frameLocator("iframe[srcdoc]").first();
  }
  return page.frameLocator(canvas);
}

export const target = (page: Page, part: Part) =>
  surface(page).getByText(labels[part]).filter({ visible: true }).first();

export async function drawn(page: Page, part: Part) {
  const editor = page.url().startsWith(urls.developer) && !await page.locator(playing).count();
  const subject = editor ? page.frameLocator(canvas).getByText(labels[part]).first() : target(page, part);
  return subject.evaluate(node => {
    const card = node.closest("[data-lg-choice]") || node;
    const style = getComputedStyle(card), words = getComputedStyle(node);
    const mark = getComputedStyle(card, "::before");
    return {
      text: node.textContent?.replace(/×$/, "").trim(), fontSize: words.fontSize, weight: words.fontWeight, colour: words.color,
      width: style.width, height: style.height, borderWidth: style.borderTopWidth, borderColour: style.borderTopColor,
      marker: mark.content === "none" ? null : [mark.width, mark.height, mark.borderRadius],
    };
  }, undefined, { timeout: 350 }).catch(() => null);
}

// Record the visible presentation, including the words of a bar that replaced a select.
export async function observe(page: Page, walk: Walk, rows?: Locator) {
  const state = await page.evaluate(() => {
    function visible(el: Element) { return el.checkVisibility({ checkVisibilityCSS: true }) && el.getClientRects().length; }
    function words(css: string) {
      return [...document.querySelectorAll<HTMLElement>(css)].filter(visible)
        .map(e => e.innerText.replace(/\s+/g, " ").trim()).filter(Boolean).join(" · ");
    }
    const save = [...document.querySelectorAll<HTMLButtonElement>("#lg-section-save,#lg-variant-save")].find(visible);
    const element = document.querySelector<HTMLSelectElement>("select[data-here-role]");
    return {
      element: element && visible(element) ? element.selectedOptions[0]?.label : words("[data-here-role] + [data-choice-bar] [aria-pressed=true]"),
      tab: words(".studio-cell-inspector [role=tab][aria-selected=true],.lg-qtabs [aria-selected=true],.lg-qtab.active"),
      save: !save ? "absent" : save.disabled || save.getAttribute("aria-disabled") === "true" || save.closest("[inert]") ? "disabled" : "enabled",
      status: words("[data-insp-save-status],#lg-section-error,[data-look-status],[data-play-status],#lg-quote-error"),
      checks: words("[data-studio-validation-chip],[data-studio-drawer-panel=validation]"),
    };
  });
  const fields = await rows?.filter({ visible: true }).evaluateAll(nodes => nodes.map(row => {
    const shown = (css: string) => [...row.querySelectorAll<HTMLElement>(css)]
      .filter(el => el.getClientRects().length && el.checkVisibility({ checkVisibilityCSS: true }));
    const label = (el: HTMLElement) => el.getAttribute("data-insp-option") || el.innerText.trim() || el.getAttribute("aria-label") || "";
    const selects = shown("select") as HTMLSelectElement[];
    const inputs = shown("input[type=number],input[type=text]") as HTMLInputElement[];
    const units = shown('[data-look-control="number"] > span,[data-look-note],output').map(label).filter(Boolean);
    const pressed = shown("button[aria-pressed=true]:not([data-look-desktop]),[role=radio][aria-checked=true],label:has(input:checked)");
    return {
      label: (shown("[data-part-caption],.form-label,legend")[0] ?? shown(":scope > span:first-child:not([data-here-dot])")[0])?.innerText.trim(),
      value: inputs.map(i => i.value),
      hint: inputs.map(i => i.value ? "" : i.placeholder),
      word: [...selects.map(s => s.selectedOptions[0]?.label), ...pressed.map(label), ...units],
      reset: shown("button").some(b => /reset/i.test(label(b))) ? "yes" : "no",
    };
  })) ?? [];
  const parts = page.url().includes("/quotes/") ? [] : subjects[walk];
  const canvas = Object.fromEntries(await Promise.all(parts.map(async part => [part, await drawn(page, part)])));
  return { ...state, rows: fields, canvas };
}

export async function photograph(page: Page, folder: string, id: string, images: string[], subject?: Locator) {
  async function shoot(name: string) {
    await page.screenshot({ path: join(folder, name), fullPage: false, timeout: 3500 });
    images.push(name);
  }
  await shoot(id + ".png");
  if (!subject || !await subject.isVisible()) return;
  // IntersectionObserver accounts for clipping by the inspector and the canvas iframe.
  const inside = await subject.evaluate(el => new Promise<boolean>(resolve => {
    const timer = setTimeout(() => { observer.disconnect(); resolve(true); }, 600);
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      observer.disconnect();
      resolve(entry.intersectionRatio >= 0.99);
    });
    observer.observe(el);
  }), undefined, { timeout: 700 });
  if (inside) return;
  await subject.scrollIntoViewIfNeeded({ timeout: 1200 });
  await shoot(id + "-detail.png");
}

export function diagnostics(page: Page, folder: string, walk: Walk, width: number) {
  let step = 0;
  const spans: Span[] = [];
  const requests = new WeakMap<Request, Span & { step: number; status?: number }>();
  const log = (file: string, data: object) => appendFileSync(join(folder, file + ".jsonl"),
    JSON.stringify({ walk, width, step, ...data }) + "\n");
  page.on("console", msg => {
    if (msg.type() === "error") log("console-errors", { message: msg.text().slice(0, 500) });
  });
  page.on("pageerror", error => log("page-errors", { message: error.message.slice(0, 500) }));
  page.on("request", req => {
    const item = { start: performance.now(), step };
    spans.push(item);
    requests.set(req, item);
  });
  page.on("response", res => {
    const item = requests.get(res.request());
    if (item) item.status = res.status();
  });
  function finish(req: Request, error?: string) {
    const item = requests.get(req);
    if (!item) return;
    item.end = performance.now();
    const record = { step: item.step, method: req.method(), path: cleanPath(req.url()),
      status: item.status ?? null, ms: Math.round(item.end - item.start), error };
    if (error || (item.status ?? 0) >= 400) log("failed-requests", record);
    if (record.ms > 3000) log("slow-requests", record);
  }
  page.on("requestfinished", req => finish(req));
  page.on("requestfailed", req => finish(req, req.failure()?.errorText ?? "failed"));
  return { spans, mark(n: number) { step = n; } };
}
