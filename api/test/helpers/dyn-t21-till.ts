// The checkout of T21 as its cases see it. The cases were written first; the inside of this file follows.
import type { Charge, PriceSide } from "./t07-checkout";
export { closeBrowser, hasBrowser } from "./t07-checkout";

export type Letter = "A" | "B" | "C";
export interface Order {
  picked: Letter; source?: "offer" | "app_account";
  /** The regular price in the editor's box, in cents; 2499 where nothing is said. The card company always has 2999. */
  typed?: number;
  /** Plans and line in one Checkout, Pay in another. */ apart?: boolean;
  /** Only the picked plan is offered. */ alone?: boolean;
  line?: false; yen?: boolean; renewal?: "ok" | "fails" | "silent";
}
/** What the page said at one moment, noted inside the page. */
export interface Moment {
  at: number; payable: boolean; tryAgain: boolean; bought: boolean; picked: Letter | "";
  line: string; crossed: string[]; card: string[]; button: string; text: string[];
}
export interface Said { crossed: string[]; card: string[]; line: string; button: string; text: string[] }
export interface Till {
  side: PriceSide & { charges: Charge[] }; moments: Moment[];
  until(name: string, test: (moment: Moment) => boolean, from?: number): Promise<Moment>;
  firstPayable(): Promise<Moment>; pick(plan: Letter): Promise<Moment>; press(): Promise<"bought" | "asked again">;
  /** Lines the page says beyond those of the same screen when all is well. */ added(moment: Moment): string[];
  laterCharge(): Promise<{ cents: number; currency: string; weeks: number }>;
  /** When the page began to wait for the renewal price. */ waitingSince(): number;
  readableAgain(): void; tryAgain(): Promise<Moment>;
  record(name: string, moment: Moment): Said; recordLines(name: string, moments: Moment[]): string[];
  close(): Promise<void>;
}
export function plain(_sentence: string): boolean { throw new Error("not built yet"); }
export function asRecorded(_name: string): any { throw new Error("not built yet"); }
export async function openTill(_order: Order): Promise<Till> { throw new Error("not built yet"); }
