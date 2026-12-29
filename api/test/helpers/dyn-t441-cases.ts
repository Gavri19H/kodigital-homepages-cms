import { it } from "vitest";

const names = ["",
  "T441.1-1 S0:CHECK-IDS-FOCUS",
  "T441.1-2 S0:OFFER-APPLE-PAY-LOOK",
  "T441.1-3 S0:APPLE-PAY-LEAVE",
  "T441.1-4 S0:PLAN-MORE-BOX-HEIGHTS",
  "T441.1-5 S0:OFFER-LONG-HINTS",
  "T441.1-6 S0:OFFER-FALLBACK-CODE",
  "T441.1-7 S0:FORECAST-ADDRESS-DROPPED",
  "T441.1-8 S0:KEYS-MODE-AFTER-RELOAD",
  "T441.1-9 S0:NEW-OFFER-SMALL-REST",
  "T441.1-10 S0:OFFER-ID-HIDDEN-NAME",
  "T441.1-11 S0:OFFER-PLANS-SMALL-LOOKS",
  "T441.1-12 S0:PRICE-LINE-STALE-KIND",
  "T441.1-13 S0:OFFER-TRIAL-LINE",
  "T441.1-14 S0:PRICE-LISTS-ADD-PLACE",
  "T441.1-15 S0:PRICES-TITLE-TWICE",
  "T441.1-16 S0:OFFER-PURCHASE-LABELS-LOOK",
  "T441.1-17 S0:NEW-OFFER-LABEL-FOLDS",
  "T441.1-18 S0:OFFER-READY-LOOK",
  "T441.1-19 S0:NEW-OFFER-LISTS-LEFT",
  "T441.1-20 S0:NEW-OFFER-PAYMENT-WORDS",
];

export type Width = 390 | 1280;
export const widths = [390, 1280] as const;
export type Check = (pressed: string, saw: unknown, expected: string, ok: boolean) => void;

// Each case reports its own observations even when several rows use the same visit.
export function visit(width: Width, rows: number[], run: (row: (id: number, step: string, action: (check: Check) => Promise<void>) => Promise<void>) => Promise<void>, suffix = "") {
  const errors = new Map(rows.map(id => [id, [] as string[]]));
  const seen = new Set<number>();
  let running: Promise<void> | undefined;
  const record = (id: number, message: string) => errors.get(id)!.push(message.replace(/\s+/g, " "));
  const start = () => run(async (id, step, action) => {
    seen.add(id);
    try {
      await action((pressed, saw, expected, ok) => {
        if (!ok) record(id, [step, pressed, "saw", JSON.stringify(saw)?.slice(0, 330), "expected", expected].join(" "));
      });
    } catch (e) { record(id, step + " saw " + String(e).split("\n")[0] + " expected usable controls"); }
  }).catch(e => {
    for (const id of rows) record(id, "open or finish visit saw " + String(e).split("\n")[0] + " expected working editor");
  });
  for (const id of rows) it(names[id] + " " + width + suffix, async () => {
    await (running ??= start());
    if (!seen.has(id)) record(id, "open saw no measurement expected case to run");
    const bad = errors.get(id)!;
    if (bad.length) throw new Error(bad.join(" | "));
  }, 190_000);
}
