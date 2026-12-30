// The height a part needs so that the Cards and Columns on its corners cover nothing around it: room over it for the
// bottom corners, room under it for the top corners, none where it is as tall as they are. `inside` = the part itself
// takes the room, so what it gets for one edge counts for the other. The page (client/place.ts) and the canvas
// (r6-p07/canvas.ts) both use it. ES5 tokens: the canvas embeds this source.
export function cornerRoom(parts: { edge: string; height: number }[], height: number, inside: boolean): { top: number; bottom: number } {
  var over = 0, under = 0;
  parts.forEach(function (part) {
    if (part.edge === "top") under = Math.max(under, part.height - height);
    else over = Math.max(over, part.height - height);
  });
  if (over <= .5) over = 0;
  if (inside) under -= over;
  return { top: over, bottom: under > .5 ? under : 0 };
}
