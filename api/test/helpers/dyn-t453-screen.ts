import type { Page } from "playwright";
import { browserWindows, question, openQuestion, type Ask } from "./dyn-t229-question";
import { design } from "./dyn-t229-design";
import { until } from "./dyn-t133-page";
import { report } from "./dyn-t453-check";

export async function check(press: string, work: (issues: string[]) => Promise<void>) {
  const issues: string[] = [];
  try { await work(issues); }
  catch (e) { issues.push((e as Error).message.slice(0, 450)); }
  report(press, issues.filter(Boolean));
}

export async function measure(p: Page, name: string, width: number, issues: string[], ask?: Ask, tabs = false) {
  await until(p, async () => browserWindows(p).length > 0 || Boolean(await openQuestion(p)), Boolean, 4000);
  const dialog = p.locator("dialog.studio-confirm[open]");
  if (await dialog.count() !== 1) {
    issues.push("saw " + (browserWindows(p).join(", ") || await openQuestion(p) || "no question") + ", expected one CMS question " + (ask?.title ?? name));
    return false;
  }
  if (!ask) {
    const title = (await dialog.getAttribute("aria-label")) || "";
    const line = (await dialog.locator("p").allTextContents()).join(" ");
    const action = (await dialog.locator("button").last().innerText()).trim();
    if (!title.endsWith("?") || !action || /^(OK|Yes|Confirm|Continue)$/i.test(action) || action.split(/\s+/).length > 3)
      issues.push(JSON.stringify([title, action]) + ", expected a question and a short named action");
    ask = { title, line, action };
  }
  issues.push(await question(p, ask));
  issues.push(...await design(p, "t453-" + name, width, { tabs }));
  return true;
}
