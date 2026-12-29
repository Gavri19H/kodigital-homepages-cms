// Shared by the visitor and the script-free editor preview. Coordinates are CSS pixels.
export function ticket(ctx: {
  save(): void; restore(): void; beginPath(): void; fill(): void; stroke(): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  moveTo(x: number, y: number): void; lineTo(x: number, y: number): void;
  setLineDash(segments: number[]): void;
  lineWidth: number; strokeStyle: unknown; globalCompositeOperation: string;
}, width: number, height: number, x?: number, y?: number) {
  const r = Math.min(14, height / 8, width / 10);
  const seam = height * .75;
  if (x !== undefined && y !== undefined) return Math.hypot(Math.min(x, width - x), y - seam) > r;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  for (const edge of [0, width]) {
    ctx.beginPath();
    ctx.arc(edge, seam, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  ctx.moveTo(r, seam);
  ctx.lineTo(width - r, seam);
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.restore();
  return true;
}
