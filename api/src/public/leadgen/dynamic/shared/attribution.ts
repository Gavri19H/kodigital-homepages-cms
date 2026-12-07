export type AdTouch = {
  source: string;
  click_ids: Record<string, string>;
  at: string;
  utm?: Record<string, string>;
};

export type AdIds = { first?: AdTouch; latest?: AdTouch; fbp?: string; fbc?: string };

export const CLICK_ID_PARAMS = ["fbclid", "gclid", "ttclid", "aleid", "alart"] as const;

export type LinkCodes = { discount?: string; referral?: string };
