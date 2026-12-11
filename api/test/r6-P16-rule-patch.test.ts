import { expect, it } from "vitest";
import { resolve } from "node:path";

// Stored/API projection of snapshot-3 rule 6. The database stores NULL for Match all.
const original = { public_id:"lgfr_01M7TSPE917JW5B3M4AXBPBS8T", rule_name:"Fundera Redirect",
  rule_type:"redirect_direct_offer", priority:1, status:"active", match_mode:null, conditions_json:{groups:[]},
  target_offer_id:5, redirect_pct:100, redirect_show_seconds:5, redirect_display:"banner", redirect_url:null,
  redirect_url_allowlisted:false };

const load = () => import(resolve("src/public/leadgen/dynamic/r6-p16/rule-edit.ts"));
it.each([
  ["rule_name", "Only returning visitors"], ["priority", 9], ["status", "disabled"], ["match_mode", "any"],
  ["conditions_json", { groups: [{ field:"state", op:"eq", value:"CA" }] }], ["target_offer_id", 10],
  ["redirect_pct", 0], ["redirect_show_seconds", 11], ["redirect_display","animation"],
  ["redirect_url_allowlisted", true], ["redirect_url", "https://example.org/offer"],
])("writes only the changed %s", async (key, value) => {
  const { rulePatch } = await load();
  const base = String(key).startsWith("redirect_url") ? {...original, redirect_show_seconds:null, redirect_display:null} : original;
  expect(rulePatch(base, {...base, [String(key)]:value})).toEqual({[String(key)]:value});
});
it("keeps null defaults, opaque conditions and a non-default duration on an untouched save", async () => {
  const { rulePatch } = await load();
  const raw = {...original, redirect_show_seconds:23, conditions_json:{future:true}};
  expect(rulePatch(raw, {...raw, match_mode:"all"})).toEqual({});
});
it("clears only active redirect fields when leaving the redirect type", async () => {
  const { rulePatch } = await load();
  expect(rulePatch(original, {...original, rule_type:"eligibility"})).toEqual({rule_type:"eligibility",
    target_offer_id:null, redirect_pct:null, redirect_show_seconds:null, redirect_display:null});
});
it("switches timing without reviving or saving a hidden field", async () => {
  const { rulePatch } = await load();
  expect(rulePatch(original, {...original, redirect_show_seconds:null})).toEqual({redirect_show_seconds:null, redirect_display:null});
  const immediate = {...original, redirect_show_seconds:null, redirect_display:null, redirect_url:"https://example.org", redirect_url_allowlisted:true};
  expect(rulePatch(immediate, {...immediate, redirect_show_seconds:8})).toEqual({redirect_show_seconds:8, redirect_display:"banner", redirect_url:null, redirect_url_allowlisted:false});
});
