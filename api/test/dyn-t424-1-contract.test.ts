import {describe,it,expect} from "vitest";
import {role} from "../src/public/leadgen/look/roles/header_counter";
import shape from "../src/public/leadgen/look/shape.v2.json";
import {keys as k} from "./helpers/dyn-t424-check";
import { lookCss, type RoleDef } from "../src/public/leadgen/look";
import { lookAfterOrder, lookSideCss } from "../src/public/leadgen/look/css";

const bp = { desktopMin: "760px", mobileMax: "490px" };
const mark = { part: "part-choice", selector: ".mark" };
const photo = { part: "part-choice", selector: ".photo", outOfFlowBefore: ".mark,.badge" };
const roles: RoleDef[] = [
  { id: "answer_picture", label: "Media", owner: "S2", elements: [photo, { part: "part-choice", selector: ".other" }] },
  { id: "answer_tick", label: "Mark", owner: "S4", elements: [mark] },
];
const { shown } = lookAfterOrder(roles);
const first = `:is(.photo:nth-child(1 of ${shown}:not(.mark,.badge)))`;

describe("piece 5",()=>{
  const excluded=shape.values["place.above_after.<role>"].not_on;
  it(k[1]+" selector and ink",()=>{
    const sheet=lookCss(".root",{header_counter:{"text.colour":"#123456"}},bp);
    if(!role.elements.length||!sheet.includes("lg-frame-header-counter")||!sheet.includes("#123456"))
      throw Error("Pick counter text colour → saw "+role.elements.length+" elements and "+sheet.slice(0,150)+", expected #123456 on the rendered header counter");
  });
  it(k[22]+" tick before picture",()=>{
    expect(excluded).not.toContain("answer_picture");
  const saved = { answer_picture: { "place.above_after.answer_tick": 21 } };
  const css = lookCss(".root", saved, bp, { roles });
  expect(css).toContain(".photo:is(:scope,:scope *)");
  expect(css).toContain("margin-top:21px!important");
  const sides = lookSideCss(".root", saved, bp, { roles });
  const pair = `:has(> :is(.mark)${shown} + ${first},`;
  const scoped = sides.split("@scope (:root){")[1]?.split("@scope")[0];
  expect(scoped?.split(pair)[1]?.split("}")[0]).toContain("{padding-top:0!important");
  expect(sides).not.toContain(`:has(> ${first})`);
  const part = lookSideCss(".root", saved, bp, { roles, partScope: "[data-lg-look]" });
  expect(part).toContain(`+ :is(.photo[data-lg-look]:nth-child(1 of ${shown}:not(.mark,.badge)),[data-lg-look] .photo:nth-child`);
  expect(lookSideCss(".root", { answer_picture: {} }, bp, { roles })).toBe("");
});
  // CP-E80 specifically withdraws progress_fill. TR-020's page-only wording predates that exemption.
  it(k[23]+" eligible targets",()=>{
    if([...excluded].sort().join()!=="page,progress_fill")
      throw Error("Open Space above after another element → excluded "+excluded.join(", ")+", expected only page and progress_fill");
  });
});
