// Port of the mission picture comparison (tools/measure/pdiff.cjs): perceptual pixel diff (pixelmatch, YIQ threshold 0.1,
// anti-aliasing ignored) at CSS-pixel size, optional masked regions grey on both pictures. Returns % differing pixels of the
// unmasked area and the count of 8x8 cells that changed (>= 20% of the cell's pixels differ, OR the cell's mean colour moved
// by >= 3 dE: catches flat tints the 0.1 threshold ignores), plus the biggest changed regions.
// pixelmatch = playwright-core's third_party copy (same code as pixelmatch 5.3.0); sharp resizes to the CSS-pixel size.
import { createRequire } from 'node:module';
import path from 'node:path';
import sharp from 'sharp';

type PixelMatch = (a: Uint8Array | Buffer, b: Uint8Array | Buffer, out: Uint8Array | Buffer | null, w: number, h: number,
  o?: { threshold?: number; includeAA?: boolean; diffColor?: number[]; alpha?: number }) => number;
const req = createRequire(import.meta.url);
const pixelmatch = req(path.join(path.dirname(req.resolve('playwright-core/package.json')), 'lib/third_party/pixelmatch.js')) as PixelMatch;

export type Mask = [number, number, number, number];
export interface PdiffResult { flags: Uint8Array | null; pct: number; px: number; maskedPct: number; cells: number; cellPct: number; tintCells: number; bigCells: number; regions: { cells: number; px: number; box: Mask }[] }

const lab = (c: number[]) => {
  const f = (x: number) => { x /= 255; return x > 0.04045 ? Math.pow((x + 0.055) / 1.055, 2.4) : x / 12.92; };
  const [r, g, b] = c.map(f) as [number, number, number];
  let X = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, Y = r * 0.2126 + g * 0.7152 + b * 0.0722, Z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const t = (v: number) => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  X = t(X); Y = t(Y); Z = t(Z);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)] as [number, number, number];
};
const dE = (a: number[], b: number[]) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
async function load(f: string, W: number, H: number): Promise<Buffer> { return (await sharp(f).resize(W, H, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data; }

export async function pdiff(a: string, b: string, W: number, H: number, masks: Mask[] = [], outPng: string | null = null, opts: { threshold?: number; keep?: boolean } = {}): Promise<PdiffResult> {
  const A = await load(a, W, H), B = await load(b, W, H); const M = new Uint8Array(W * H);
  for (const m of masks) {
    const x0 = Math.max(0, Math.floor(m[0])), y0 = Math.max(0, Math.floor(m[1])), x1 = Math.min(W, Math.ceil(m[0] + m[2])), y1 = Math.min(H, Math.ceil(m[1] + m[3]));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { M[y * W + x] = 1; const i = (y * W + x) * 4; A[i] = B[i] = 128; A[i + 1] = B[i + 1] = 128; A[i + 2] = B[i + 2] = 128; A[i + 3] = B[i + 3] = 255; }
  }
  const A0 = Buffer.from(A), B0 = Buffer.from(B); let tintCells = 0;
  const D = Buffer.alloc(W * H * 4); const n = pixelmatch(A, B, D, W, H, { threshold: opts.threshold ?? 0.1, includeAA: false, diffColor: [255, 0, 0], alpha: 0.25 });
  let masked = 0; for (let i = 0; i < W * H; i++) masked += M[i]!; const area = W * H - masked;
  // changed cells + bounding boxes of changed regions (rows of cells)
  const C = 8; let cells = 0; const cw = Math.ceil(W / C), ch = Math.ceil(H / C); const grid = new Uint8Array(cw * ch), cd = new Uint32Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let d = 0, t = 0;
    for (let y = cy * C; y < Math.min(H, cy * C + C); y++) for (let x = cx * C; x < Math.min(W, cx * C + C); x++) { const i = (y * W + x) * 4; if (M[y * W + x]) continue; t++; if (D[i] === 255 && D[i + 1] === 0 && D[i + 2] === 0) d++; }
    let tint = false;
    if (t >= 16) {
      let a0 = 0, a1 = 0, a2 = 0, b0 = 0, b1 = 0, b2 = 0;
      for (let y = cy * C; y < Math.min(H, cy * C + C); y++) for (let x = cx * C; x < Math.min(W, cx * C + C); x++) { if (M[y * W + x]) continue; const i = (y * W + x) * 4; a0 += A0[i]!; a1 += A0[i + 1]!; a2 += A0[i + 2]!; b0 += B0[i]!; b1 += B0[i + 1]!; b2 += B0[i + 2]!; }
      const e = dE([a0 / t, a1 / t, a2 / t], [b0 / t, b1 / t, b2 / t]); if (e >= 3) { tint = true; tintCells++; }
    }
    cd[cy * cw + cx] = d; if (t && (d / t >= 0.2 || tint)) { cells++; grid[cy * cw + cx] = 1; }
  }
  // largest connected changed region (in cells)
  let big = 0; const regs: PdiffResult['regions'] = []; const seen = new Uint8Array(cw * ch);
  for (let k = 0; k < cw * ch; k++) {
    if (!grid[k] || seen[k]) continue;
    let sz = 0, rpx = 0, x0 = cw, y0 = ch, x1 = 0, y1 = 0; const st = [k]; seen[k] = 1;
    while (st.length) {
      const q = st.pop()!; sz++; const qx = q % cw, qy = (q / cw) | 0; rpx += cd[q]!; x0 = Math.min(x0, qx); y0 = Math.min(y0, qy); x1 = Math.max(x1, qx); y1 = Math.max(y1, qy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const nx = qx + dx, ny = qy + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue; const nk = ny * cw + nx; if (grid[nk] && !seen[nk]) { seen[nk] = 1; st.push(nk); } }
    }
    big = Math.max(big, sz); regs.push({ cells: sz, px: rpx, box: [x0 * C, y0 * C, (x1 - x0 + 1) * C, (y1 - y0 + 1) * C] });
  }
  // patches ranked by differing pixels (picture area), the biggest 8; cells = connected 8x8 cells, box = its bounding box in CSS px
  const regions = regs.sort((p, q) => q.px - p.px || q.cells - p.cells).slice(0, 8);
  if (outPng) await sharp(D, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile(outPng);
  let flags: Uint8Array | null = null;
  if (opts.keep) { flags = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { const j = i * 4; if (D[j] === 255 && D[j + 1] === 0 && D[j + 2] === 0 && !M[i]) flags[i] = 1; } }
  return { flags, pct: area ? Math.round(n / area * 10000) / 100 : 0, px: n, maskedPct: Math.round(masked / (W * H) * 1000) / 10, cells, cellPct: Math.round(cells / (cw * ch) * 10000) / 100, tintCells, bigCells: big, regions };
}
