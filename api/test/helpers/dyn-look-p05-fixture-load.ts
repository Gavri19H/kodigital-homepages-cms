// P05 fixture funnel = reference funnel (PLAN-P05 §5.0): loads test/fixtures/dyn-look-p05-allparts.json through the
// product's own create and save routes, one screen per entry of look/map. The same code serves a running local copy
// (the command below) and an in-test database (`loadFixture` with a call that goes to the admin router).
//
//   npx tsx test/helpers/dyn-look-p05-fixture-load.ts --base http://127.0.0.1:975<n>
//     --fixture test/fixtures/dyn-look-p05-allparts.json --out <file for the ids>
//
// The order matters. On the newer engine a save of a placed part or of the frame moves old options into the looks
// (write-through), so both are saved before the move to that engine; the theme comes after it, because a theme of the
// newer engine is refused on a classic funnel. The load then reads everything back and fails when an old option was
// changed, moved or dropped, or when any look is stored.
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** One screen: `entry` is its look/map entry, `section` the body of POST /sections. `placed: false` = a pop-up that
 *  only a rule opens. A string "@section:<entry>", "@offer:<name>", "@theme" or "@funnel" stands for that record's id. */
export interface FixtureScreen { entry: string; placed?: false; section: Obj }
export interface Fixture {
  about: string;
  quote: Obj;
  theme: Obj;
  /** The funnel's own values beside its saved theme. */
  funnel_theme: Obj;
  frame: Obj;
  offers: Record<string, Obj>;
  screens: FixtureScreen[];
  /** Quote settings by route: variables, popups, progress, flow. */
  settings: Partial<Record<keyof typeof SETTINGS, Obj>>;
}
export interface FixtureIds {
  quote: string; funnel: string; variant: string; theme: string;
  offers: Record<string, string>;
  /** Map entry → section public id. */
  sections: Record<string, string>;
}
/** A request to the admin API; `path` starts after /api/admin/leadgen. */
export type AdminCall = (method: string, path: string, body?: unknown) => Promise<{ status: number; text: string }>;

const SETTINGS = {
  variables: "/dyn/l1/variables?quote_id=", popups: "/dyn/l7/settings?quote=", progress: "/dyn/l6/progress?quote=",
  flow: "/dyn/l12/flow?quote_id=",
} as const;

/** The header a save of the Variables tab needs (WORK-24DEC item 15): the version that is stored, read first as the tab does.
 *  Nothing for other saves, and nothing from a server that gives no version (an older base). */
export async function variablesStamp(method: string, path: string, get: (path: string) => Response | Promise<Response>): Promise<Record<string, string>> {
  const stamp = method === "PUT" && path.startsWith(SETTINGS.variables) ? (await get(path)).headers.get("X-L1-Revision") : null;
  return stamp ? { "X-L1-Revision": stamp } : {};
}

/** The paths where `got` does not hold what `want` holds (keys the product adds are not a difference). */
export function missing(want: unknown, got: unknown, path = ""): string[] {
  if (isObj(want) && isObj(got)) return Object.keys(want).flatMap(k => missing(want[k], got[k], path ? `${path}.${k}` : k));
  if (Array.isArray(want) && Array.isArray(got) && want.length === got.length) {
    return want.flatMap((v, i) => missing(v, got[i], `${path}[${i}]`));
  }
  return isDeepStrictEqual(want, got) ? [] : [`${path}: ${JSON.stringify(want)} became ${JSON.stringify(got)}`];
}
/** The paths of every stored look (a filled `look` or `looks`). */
function looksIn(v: unknown, path = ""): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => looksIn(x, `${path}[${i}]`));
  if (!isObj(v)) return [];
  return Object.entries(v).flatMap(([k, x]) => (k === "look" || k === "looks") && isObj(x) && Object.keys(x).length
    ? [`${path}.${k}`] : looksIn(x, `${path}.${k}`));
}

/** `older` puts the new funnel on the older engine first (markOlderEngine), where the old options are saved: a new funnel
 *  is born on the newer one. Without it (the command, on a copy that makes them so) the check below fails and says why. */
export async function loadFixture(call: AdminCall, fixture: Fixture, older?: (funnel: string) => Promise<void>): Promise<FixtureIds> {
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await call(method, path, body);
    if (res.status < 200 || res.status > 299) throw new Error(`${method} ${path} was refused (${res.status}): ${res.text.slice(0, 600)}`);
    return JSON.parse(res.text) as Obj;
  };
  const refs = new Map<string, string>();
  const fill = <T>(v: T): T => {
    if (typeof v === "string" && /^@(section:|offer:|theme$|funnel$)/.test(v)) {
      const id = refs.get(v);
      if (!id) throw new Error(`The fixture names ${v} before it exists`);
      return id as T;
    }
    if (Array.isArray(v)) return v.map(fill) as T;
    return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) as T : v;
  };
  const keep = (ref: string, id: unknown): string => {
    if (typeof id !== "string" || !id) throw new Error(`The product gave no id for ${ref}`);
    refs.set(ref, id);
    return id;
  };

  const theme = keep("@theme", ((await send("POST", "/themes", fixture.theme)).item as Obj | undefined)?.id);
  const offers: Record<string, string> = {};
  for (const [name, doc] of Object.entries(fixture.offers)) {
    offers[name] = keep(`@offer:${name}`, (await send("POST", "/dyn/l8/offers", doc)).id);
  }
  const sections: Record<string, string> = {};
  for (const { entry, section } of fixture.screens) {
    if (sections[entry]) throw new Error(`Two screens for ${entry}`);
    sections[entry] = keep(`@section:${entry}`, (await send("POST", "/sections", fill(section))).public_id);
  }

  const created = await send("POST", "/quotes", fixture.quote);
  const quote = String(created.public_id);
  const [first] = created.funnels as { public_id: string; variants: { public_id: string }[] }[];
  const funnel = keep("@funnel", first?.public_id), variant = String(first!.variants[0]!.public_id);
  await older?.(funnel);
  await send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: fill(fixture.frame) });
  // "Move to the new engine", the product's one switch (admin/leadgen/looks-move/route.ts).
  const { token } = await send("GET", `/dyn/looks-move/${funnel}/compare`);
  await send("POST", `/dyn/looks-move/${funnel}`, { token });
  await send("PUT", `/funnels/${funnel}/theme`, { theme_json: { ...fill(fixture.funnel_theme), theme_id: theme } });
  await send("PUT", `/variants/${variant}`, { pages: fixture.screens.filter(s => s.placed !== false)
    .map(({ entry }) => ({ name: entry, slots: [{ kind: "fixed", section_id: sections[entry] }] })) });
  for (const [area, settings] of Object.entries(fixture.settings)) {
    await send("PUT", SETTINGS[area as keyof typeof SETTINGS] + quote, fill(settings));
  }

  const faults: string[] = [];
  if ((await send("GET", `/funnels/${funnel}/engine`)).dyn_engine !== true) faults.push("the funnel is not on the newer engine");
  const check = (what: string, want: unknown, got: unknown) => {
    faults.push(...missing(want, got).map(p => `${what} ${p}`), ...looksIn(got).map(p => `${what}: a look is stored at ${p}`));
  };
  for (const { entry, section } of fixture.screens) {
    const stored = await send("GET", `/sections/${sections[entry]}`);
    check(entry, fill(section.content_json), stored.content_json);
    if (section.dyn !== undefined) check(`${entry} settings`, fill(section.dyn), stored.dyn);
  }
  check("frame", fill(fixture.frame), (await send("GET", `/funnels/${funnel}/frame`)).frame_config);
  const stored = await send("GET", `/funnels/${funnel}/theme?looks=1`);
  check("funnel theme", fill(fixture.funnel_theme), { ...stored.theme as Obj, ...stored.own as Obj, looks: stored.looks });
  check("theme", fixture.theme, (await send("GET", `/themes/${theme}`)).item);
  for (const [area, settings] of Object.entries(fixture.settings)) {
    const got = await send("GET", SETTINGS[area as keyof typeof SETTINGS] + quote);
    check(area, fill(settings), isObj(got.settings) ? got.settings : got);
  }
  if (faults.length) throw new Error(`The fixture was not stored as written:\n${faults.join("\n")}`);
  return { quote, funnel, variant, theme, offers, sections };
}

async function main(argv: string[]): Promise<void> {
  const arg = (name: string): string => {
    const at = argv.indexOf(`--${name}`), value = at < 0 ? undefined : argv[at + 1];
    if (!value) throw new Error("usage: dyn-look-p05-fixture-load.ts --base http://127.0.0.1:<port> --fixture <json> --out <json>");
    return value;
  };
  const base = arg("base").replace(/\/$/, ""), out = arg("out");
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error("refused: only a local copy (http://127.0.0.1:<port>)");
  const fixture = JSON.parse(readFileSync(arg("fixture"), "utf8")) as Fixture;
  const ids = await loadFixture(async (method, path, body) => {
    const url = `${base}/api/admin/leadgen`, stamp = await variablesStamp(method, path, p => fetch(url + p));
    const res = await fetch(url + path, { method, headers: { "content-type": "application/json", ...stamp },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  }, fixture);
  writeFileSync(out, JSON.stringify({ base, ...ids }, null, 1) + "\n");
  console.log(`loaded ${Object.keys(ids.sections).length} screens: ${base}/admin/leadgen/quotes/${ids.quote}/edit (ids in ${out})`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e: Error) => { console.error(e.message); process.exit(1); });
}
