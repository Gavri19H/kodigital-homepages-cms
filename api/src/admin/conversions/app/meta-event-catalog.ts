// Standard Facebook event names (Part B, L8). Facebook optimises and reports
// best on its standard events; any other name is sent as a custom event.
export const META_STANDARD_EVENTS = Object.freeze([
  { value: "Purchase", label: "Purchase" },
  { value: "Lead", label: "Lead" },
  { value: "CompleteRegistration", label: "Complete registration" },
  { value: "Subscribe", label: "Subscribe" },
  { value: "Contact", label: "Contact" },
  { value: "SubmitApplication", label: "Submit application" },
  { value: "AddToCart", label: "Add to cart" },
  { value: "InitiateCheckout", label: "Initiate checkout" },
] as const);

const STANDARD = new Set<string>(META_STANDARD_EVENTS.map((event) => event.value));
// Facebook custom event names: letters, digits, spaces, underscores and dashes.
const CUSTOM_EVENT = /^[A-Za-z0-9 _-]{1,50}$/;

export function isMetaStandardEvent(value: string): boolean {
  return STANDARD.has(value);
}

export function metaCustomEventProblem(value: string): string | null {
  if (STANDARD.has(value)) return null;
  if (value.trim() === "") return "Type the custom event name.";
  return CUSTOM_EVENT.test(value) ? null : "Use up to 50 letters, numbers, spaces, dashes or underscores.";
}

