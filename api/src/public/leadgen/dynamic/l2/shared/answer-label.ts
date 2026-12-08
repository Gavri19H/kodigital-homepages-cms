import { L2_CHOICE_TYPES } from "./types";

// Every answer part that draws a question label (presets.ts labelLine) above
// its own control. Choice parts also get the phone columns and subtitle
// settings; the others only get "Question label: Hide".
export const L2_LABEL_TYPES = [
  ...L2_CHOICE_TYPES,
  "TwoButtonYesNo",
  "NumberRangeQuestion",
  "DropdownQuestion",
  "SearchableDropdownQuestion",
  "FreeTextQuestion",
  "NumberInputQuestion",
  "CurrencyInputQuestion",
  "EmailInputQuestion",
  "PhoneInputQuestion",
  "DateQuestion",
  "ZIPInputQuestion",
  "AddressAutocompleteQuestion",
] as const;

export function isChoiceType(type: unknown): boolean {
  return (L2_CHOICE_TYPES as readonly unknown[]).includes(type);
}
