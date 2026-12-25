// The copy of dyn-t11-skipped-reaches-nobody.test.ts on the shared test kit (T15.1, rows 1 and 2); it is not merged.
// This opening is the adapter: it gives the kit the names the old set-up had. Below the line nothing differs from the old file.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { END, startFunnels, type Funnel } from "./helpers/kit/funnel";
import { startPartners, type Does, type Line } from "./helpers/kit/partners";
import { startVisitors } from "./helpers/kit/visitor";

type Obj = Record<string, any>;
type Kind = "email" | "text" | "number";
interface PartnerRequest { partner: 1 | 2; at: number; method: string; url: string; headers: Record<string, string>; body: string }
type Slow = "at once" | "after 10 s" | "never";
type Visit = Awaited<ReturnType<Awaited<ReturnType<typeof startRig>>["open"]>>;
type Rig = Awaited<ReturnType<typeof startRig>>;

const ONE = "https://partner-one.example/moments", TWO = "https://partner-two.example/lead";
const DOES: Record<Slow, Does> = { "at once": "answers", "after 10 s": { after: 10_000 }, never: "never answers" };
/** The moments a funnel of three plain questions can have at all; the others need a pop-up, a price or a payment. */
const HERE = ["quote_started", "screen_seen", "part_seen", "answer", "button_tapped", "time_on_screen", "quote_completed"];

async function startRig() {
  const partners = await startPartners({ one: { kind: "moments", url: ONE }, two: { kind: "lead", url: TWO } });
  const funnels = await startFunnels(partners), visitors = await startVisitors(partners);
  const made: Record<string, Promise<Funnel>> = {};
  const funnel = (kind: Kind, skip: boolean) => made[kind + skip] ??= funnels.make({
    first: { name: "1", key: kind, asks: kind, skip },
    funnels: { A: [{ name: "2", key: "two", asks: "text" }, { name: "3", key: "three", asks: "text" }] }
  });
  const request = (l: Line): PartnerRequest => ({ partner: l.to === "one" ? 1 : 2, at: l.at, method: l.method + (l.from === "page" ? " from the page" : ""), url: l.url, headers: l.headers, body: l.body });
  async function open(o: { kind: Kind; skip: boolean; partner1: Slow }) {
    const own = await funnel(o.kind, o.skip);
    partners.tell("one", DOES[o.partner1]);
    const visit = await visitors.open(own);
    const mine = () => visit.arrived().map(request);
    const json = (r: PartnerRequest): Obj => { try { return JSON.parse(r.body); } catch { return {}; } };
    const moment = (r: PartnerRequest) => String(json(r).moment ?? "?");
    return {
      requests: mine, quiet: visit.quiet, type: visit.type, leaveField: visit.leaveField, reload: visit.reload,
      screen: async () => Number(await visit.screen()), untilScreen: (n: number) => visit.untilScreen(String(n)),
      pressSkip: () => visit.tap("Skip"), pressContinue: () => visit.tap("Continue"), pressBack: visit.back, tapSkipTwice: () => visit.tapTwice("Skip"),
      async end() { await visit.untilWords(END); await visit.leave(); },
      async close(name: string, kind: Kind) {
        if (process.env.T11_STORY) {
          mkdirSync(process.env.T11_STORY, { recursive: true });
          writeFileSync(`${process.env.T11_STORY}/${name.replace(/\W+/g, "-")}-${kind}.txt`, [
            ...visit.story().map((s) => [s.at, `page    ${s.at - visit.began} ${s.what}`] as const),
            ...mine().map((r) => [r.at, `PARTNER ${r.at - visit.began} ${r.partner} ${r.method} ${r.url} ${r.body}`] as const)
          ].sort((a, b) => a[0] - b[0]).map((l) => l[1]).join("\n"));
        }
        await visit.close();
      },
      isAnswerMoment: (r: PartnerRequest, question: string) => moment(r) === "answer" && json(r).question === (question === "one" ? o.kind : question),
      answerIn: (r: PartnerRequest): unknown => { const v = r.partner === 1 ? json(r)[o.kind] : json(r).lead?.[o.kind]; return v === undefined ? undefined : String(v); },
      momentsSeen: () => HERE.filter((m) => mine().some((r) => r.partner === 1 && moment(r) === m)), momentsOffered: () => HERE,
      story: () => mine().sort((a, b) => a.partner - b.partner).map((r) => `partner ${r.partner} ${r.method} ${r.url} ${JSON.stringify(json(r), (k, v) => (/^(id|event_id|page)$/.test(k) ? "-" : v))}`)
    };
  }
  return { open, recordedAtBase: base, async stop() { await visitors.close(); await funnels.close(); await partners.close(); } };
}

/** Row 8, written down at c9c4771bd: the moments, their order and values; ids and the page address aside. */
function base(kind: Kind, value: string): string[] {
  const told = (moment: string, more: Obj) => `partner 1 POST ${ONE} ${JSON.stringify({ event: moment, moment, id: "-", page: "-", ...more })}`;
  const one = { [kind]: value }, two = { ...one, two: "Tamberlyn" }, three = { ...two, three: "Wexcombe" };
  const comes = (have: Obj) => [told("screen_seen", have), told("part_seen", have), told("part_seen", have)];
  const left = (have: Obj, question: string, given: string) => [told("answer", { ...have, question, given, words: "" }), told("time_on_screen", have)];
  return [
    told("quote_started", {}), ...comes({}), ...(kind === "email" ? [told("email_given", one)] : []), ...left(one, kind, value), ...comes(one),
    ...left(two, "two", "Tamberlyn"), ...comes(two), ...left(three, "three", "Wexcombe"), told("quote_completed", three),
    `partner 2 POST ${TWO} ${JSON.stringify({ lead: { ...three, [kind]: kind === "number" ? Number(value) : value } })}`
  ];
}
// ---------------------------------------------------------------- below this line: the old file from its first constant on

const VALUES: Record<Kind, [string, string]> = {
  email: ["first.typed.48213@example.com", "second.typed.59327@example.com"],
  text: ["Quillmarrow Ferncastle", "Brindlewick Osterhaven"],
  number: ["48213", "59327"]
};
const KINDS: Kind[] = ["email", "text", "number"];
const LATER = { two: "Tamberlyn", three: "Wexcombe" };

/** Every way a value can travel: as it is, encoded, in other letters, grouped, in base64, or as the usual digest. */
function shapes(value: string): string[] {
  const low = value.toLowerCase();
  const out = new Set<string>();
  for (const v of new Set([value, low, value.toUpperCase()])) {
    out.add(v); out.add(encodeURIComponent(v)); out.add(encodeURIComponent(encodeURIComponent(v))); out.add(v.replace(/ /g, "+"));
    for (const d of ["sha256", "sha1", "md5"]) out.add(createHash(d).update(v).digest("hex"));
    // base64 at each of the three places a value can start at, without the letters its neighbours decide
    for (const pad of [0, 1, 2]) {
      const b = Buffer.from("\0".repeat(pad) + v).toString("base64").replace(/=+$/, "");
      out.add(b.slice(pad === 0 ? 0 : pad + 1, -1));
    }
  }
  if (/^\d+$/.test(value)) out.add(Number(value).toLocaleString("en-US"));
  return [...out].filter((s) => s.length >= 5);
}
const raw = (r: PartnerRequest): string => `${r.method} ${r.url}\n${JSON.stringify(r.headers)}\n${r.body}`;
const holds = (r: PartnerRequest, value: string): boolean => {
  const all = raw(r); const low = all.toLowerCase();
  return shapes(value).some((s) => all.includes(s) || low.includes(s.toLowerCase()));
};
const say = (r: PartnerRequest, since: number): string => `partner ${r.partner} ${r.at - since >= 0 ? "+" : ""}${r.at - since} ms ${r.method} ${r.url} ${r.body}`.slice(0, 700);

/** Requests that reached a partner from `press` on and hold the value, in words. */
const leaks = (visit: Visit, press: number, value: string): string[] =>
  visit.requests().filter((r) => r.at >= press && holds(r, value)).map((r) => say(r, press));

/** The rest of the visit: screens 2 and 3 answered, the end, the page left. The later moments and the lead must have arrived. */
async function toTheEnd(visit: Visit): Promise<void> {
  expect(await visit.screen()).toBe(2);
  await visit.type(LATER.two); await visit.pressContinue(); await visit.untilScreen(3);
  await visit.type(LATER.three); await visit.pressContinue();
  await visit.end();
}
function laterArrived(visit: Visit, press: number): void {
  const after = visit.requests().filter((r) => r.at >= press);
  const one = after.filter((r) => r.partner === 1); const two = after.filter((r) => r.partner === 2);
  expect(one.filter((r) => holds(r, LATER.two)).length, "partner 1 hears the answer of screen 2").toBeGreaterThan(0);
  expect(one.filter((r) => holds(r, LATER.three)).length, "partner 1 hears the answer of screen 3").toBeGreaterThan(0);
  expect(two.map((r) => [holds(r, LATER.two), holds(r, LATER.three)]), "one lead, with the later answers").toEqual([[true, true]]);
  expect(visit.momentsSeen(), "every moment the editor offers was sent at least once").toEqual(visit.momentsOffered());
}

describe("T11.1 what was typed and skipped reaches no partner", () => {
  let rig: Rig;
  beforeAll(async () => { rig = await startRig(); }, 240_000);
  afterAll(async () => { await rig?.stop(); }, 60_000);

  const visitCase = (name: string, body: (visit: Visit) => Promise<void>, kind: Kind, opts: { partner1?: "at once" | "after 10 s" | "never"; skip?: boolean } = {}) =>
    it(`${name} (${kind})`, async () => {
      const visit = await rig.open({ kind, skip: opts.skip ?? true, partner1: opts.partner1 ?? "at once" });
      try { await body(visit); } finally { await visit.close(name, kind); }
    }, 150_000);

  for (const kind of KINDS) {
    const [first, second] = VALUES[kind];

    visitCase("row 1: typed, Skip straight from the field", async (visit) => {
      await visit.type(first);
      const press = await visit.pressSkip();
      await visit.untilScreen(2); await visit.quiet();
      await toTheEnd(visit);
      expect(leaks(visit, press, first)).toEqual([]);
      laterArrived(visit, press);
    }, kind);

    for (const how of ["Tab", "a tap beside it"] as const) {
      visitCase(`row 2: typed, field left by ${how}, Skip`, async (visit) => {
        await visit.type(first);
        await visit.leaveField(how); await visit.quiet();
        const press = await visit.pressSkip();
        await visit.untilScreen(2); await visit.quiet();
        await toTheEnd(visit);
        expect(leaks(visit, press, first)).toEqual([]);
        laterArrived(visit, press);
      }, kind);
    }

    visitCase("row 3: typed, field left, reload, Skip", async (visit) => {
      await visit.type(first);
      await visit.leaveField("Tab"); await visit.quiet();
      await visit.reload(); await visit.untilScreen(1); await visit.quiet();
      const press = await visit.pressSkip();
      await visit.untilScreen(2); await visit.quiet();
      await toTheEnd(visit);
      expect(leaks(visit, press, first)).toEqual([]);
      laterArrived(visit, press);
    }, kind);

    visitCase("row 4: typed, Skip, Back, another value, Skip", async (visit) => {
      await visit.type(first);
      const press1 = await visit.pressSkip();
      await visit.untilScreen(2); await visit.quiet();
      await visit.pressBack(); await visit.untilScreen(1); await visit.quiet();
      await visit.type(second);
      const press2 = await visit.pressSkip();
      await visit.untilScreen(2); await visit.quiet();
      await toTheEnd(visit);
      expect({ first: leaks(visit, press1, first), second: leaks(visit, press2, second) }).toEqual({ first: [], second: [] });
      laterArrived(visit, press2);
    }, kind);

    visitCase("row 5: typed, Skip, Back, another value, Continue", async (visit) => {
      await visit.type(first);
      const press1 = await visit.pressSkip();
      await visit.untilScreen(2); await visit.quiet();
      await visit.pressBack(); await visit.untilScreen(1); await visit.quiet();
      await visit.type(second);
      const press2 = await visit.pressContinue();
      await visit.untilScreen(2); await visit.quiet();
      await toTheEnd(visit);
      expect(leaks(visit, press1, first), "the skipped value").toEqual([]);
      const answers = visit.requests().filter((r) => r.at >= press2 && r.partner === 1 && visit.isAnswerMoment(r, "one"));
      expect(answers.map((r) => visit.answerIn(r)), "answer moments for this question from the second press on").toEqual([second]);
      const leads = visit.requests().filter((r) => r.partner === 2);
      expect(leads.map((r) => visit.answerIn(r)), "leads").toEqual([second]);
      laterArrived(visit, press2);
    }, kind);

    visitCase("row 6: typed, two real taps on Skip within 300 ms", async (visit) => {
      await visit.type(first);
      const taps = await visit.tapSkipTwice();
      expect(taps.second - taps.first).toBeLessThanOrEqual(300);
      await visit.untilScreen(2); await visit.quiet();
      expect(await visit.screen()).toBe(2);
      await toTheEnd(visit);
      expect(leaks(visit, taps.first, first)).toEqual([]);
      laterArrived(visit, taps.first);
    }, kind);

    for (const slow of ["after 10 s", "never"] as const) {
      visitCase(`row 7: typed, Skip straight from the field, partner 1 answers ${slow}`, async (visit) => {
        await visit.type(first);
        const press = await visit.pressSkip();
        await visit.untilScreen(2);
        expect(Date.now() - press, "ms until screen 2 shows").toBeLessThanOrEqual(1000);
        await visit.quiet();
        await toTheEnd(visit);
        expect(leaks(visit, press, first)).toEqual([]);
        laterArrived(visit, press);
      }, kind, { partner1: slow });
    }

    visitCase("row 8: no Skip on the screen, typed, Continue", async (visit) => {
      await visit.type(first);
      await visit.pressContinue();
      await visit.untilScreen(2); await visit.quiet();
      await toTheEnd(visit);
      const seen = visit.story();
      expect(seen.filter((line) => line.includes(first)).length, "the answer is told").toBeGreaterThan(0);
      expect(seen).toEqual(rig.recordedAtBase(kind, first));
    }, kind, { skip: false });
  }
});
