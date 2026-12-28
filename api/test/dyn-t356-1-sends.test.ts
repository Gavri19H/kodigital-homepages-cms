import { describe } from "vitest";
import { inWorld } from "./helpers/dyn-t253";
import { find, finder, widths } from "./helpers/dyn-t356";
for (const width of widths) describe(width+'px',()=>{
  finder(width,'sends',()=>inWorld(width, async(_w,h)=>{await find(h.p,'sends');}));
});
