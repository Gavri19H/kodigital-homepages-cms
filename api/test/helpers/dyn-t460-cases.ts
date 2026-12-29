export const cases: Record<number,string> = {
  1: "T460.1-1 S0:BUTTON-CORNERS-TWICE",
  2: "T460.1-2 S0:EMPTY-BOX-HIDDEN-UNTIL-CUSTOM",
  3: "T460.1-3 S0:LEFT-GREYED-SENTENCE",
  4: "T460.1-4 S0:PART-GAP-LIST",
  5: "T460.1-5 S0:GRID-COLUMNS-APART",
  6: "T460.1-6 S0:HEIGHT-THREE-SETTINGS",
  7: "T460.1-7 S0:PICTURE-CARDS-HEIGHT-LIST",
  8: "T460.1-8 S0:DIFFERENT-HERE-GAP",
  9: "T460.1-9 S0:PICTURE-CARDS-SETTINGS-TWICE",
  10: "T460.1-10 S0:RESET-EVERY-PART",
  11: "T460.1-11 S0:LABEL-STYLE-NO-THEME",
  12: "T460.2-12 S0:HALF-NUMBER-READS-EMPTY",
  13: "T460.2-13 S0:NUMBER-COMMA-LEAD",
  14: "T460.2-14 S0:NUMBER-COMMA-OFFER-RULE",
  15: "T460.2-15 S0:PRICE-COMMA-REST",
  16: "T460.2-16 S0:LISTICLE-PAYOUT-COMMA",
  17: "T460.2-17 S0:WHOLE-NUMBER-COMMA",
  18: "T460.3-18 P01:CRA-083",
  19: "T460.3-19 P08:R7-045",
  20: "T460.3-20 P06:R7-024",
  21: "T460.3-21 P03:HO-152",
  22: "T460.3-22 P03:ST-163",
  23: "T460.3-23 P03:ST-159",
  24: "T460.3-24 P05:NT-28",
};

export const widths = [390,1280] as const;
export const longest = [390,641,768,900,1024,1280] as const;
export function check(ok: unknown, pressed: string, seen: unknown, wanted: string): asserts ok {
  if (!ok) throw new Error(`${pressed} → saw ${JSON.stringify(seen)?.slice(0,350)}, expected ${wanted}`.replace(/\s+/g," "));
}
export async function step(pressed: string, run: () => Promise<unknown>) {
  try { await run(); }
  catch (e) { throw new Error(pressed+" → "+String(e).replace(/\s+/g," ").slice(0,600)); }
}
