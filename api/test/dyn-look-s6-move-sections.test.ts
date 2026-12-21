import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import type { InvRow } from '../scripts/looks-copy/types';

// Run the operator command against saved captures. The pictures match at 390 and differ everywhere at 1280.
async function remaining(...rows: InvRow[]) {
  const dir = mkdtempSync(join(tmpdir(), 'looks-move-'));
  try {
    const text: InvRow = { tag: 'p', t: 'Choose a colour', box: [0, 0, 120, 16] };
    for (const width of [390, 1280]) {
      for (const side of ['ref', 'ours-after']) {
        const ref = side === 'ref', n = ref ? '01' : '02';
        const folder = join(dir, `${side}-${width}`);
        mkdirSync(folder);
        const inv = { iw: width, sw: width, ih: 16, sh: 16, htmlBg: 'none', bodyBg: 'none',
          rows: ref ? [{ ...text, da: 'data-lg-section-id=reference' }] : [text, ...rows] };
        const card = { n, key: 'colour', [width === 390 ? 'inv400' : 'inv']: inv };
        writeFileSync(join(folder, 'cards.json'), JSON.stringify({ cards: [card] }));
        const background = ref || width === 390 ? 'white' : 'black';
        await sharp({ create: { width, height: 16, channels: 3, background } }).jpeg().toFile(join(folder, n + '-settled.jpg'));
      }
    }
    execFileSync(process.execPath, ['--import', 'tsx', 'scripts/dyn-look/copy.ts', '--after', '--captures', dir, '--out', dir],
      { cwd: fileURLToPath(new URL('..', import.meta.url)) });
    return JSON.parse(readFileSync(join(dir, 'remaining.json'), 'utf8')).cards;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('writes each located section once with the paired card’s pixel percentage at both widths', async () => {
  const row: InvRow = { tag: 'div', box: [0, 0, 120, 16], anc: 'lg-section[data-lg-section-id=first]' };
  const cards = await remaining(row, row, { tag: 'div', box: [120, 0, 100, 16], da: 'data-lg-section-id=second' });
  expect(cards).toMatchObject([
    { origCard: '01', oursCard: '02', sections: ['first', 'second'], width: 390, pixelPct: 0 },
    { origCard: '01', oursCard: '02', sections: ['first', 'second'], width: 1280, pixelPct: 100 },
  ]);
});

it('keeps a paired card with an empty section list when only the reference has a section', async () => {
  expect(await remaining()).toMatchObject([
    { oursCard: '02', sections: [], width: 390, pixelPct: 0 },
    { oursCard: '02', sections: [], width: 1280, pixelPct: 100 },
  ]);
});
