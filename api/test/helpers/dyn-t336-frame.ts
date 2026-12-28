// T336.4: the colours of the page frame and of the theme, from the list to the visitor's page. The world and the walk are T127's.
import { go, openFolds, scan, type World } from "./dyn-t127-page";
export const say = (screen: string, name: string, what: string) => console.log(`T336 | ${screen} | ${name} | ${what}`);
/** First run: every setting that stands on a screen, with its choices. */
export async function look(w: World, place: string) {
  const there = await go(w, place); await openFolds(w.page);
  if (!there) say("find", place, "NOT THERE");
  for (const c of await scan(w.page)) say("find", place, `${c.kind} "${c.name}" = ${c.value} on ${c.on} [${c.opts.join(" / ")}]`.slice(0, 380));
}
