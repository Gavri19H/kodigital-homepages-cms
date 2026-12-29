import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { partOrder } from '../scripts/looks-copy/copy';
import { locateAll, observePair } from '../scripts/looks-copy/observe';
import { call, INVENTORY } from '../scripts/looks-copy/runner/lib';
import { buildProposalV1 } from '../scripts/looks-copy/to-v1';
import type { CaptureCard, Inv, InvRow } from '../scripts/looks-copy/types';
import { locatePart } from '../src/admin/leadgen/looks-copy/save-plan';
import type { LookShape } from '../src/admin/leadgen/looks-copy/types';
import { LOOK_SHAPE } from '../src/public/leadgen/look/shape';

const section = 'lg-section[data-lg-section-id=a]';
const attrs = (marker: string) => 'data-component-type=TextBlock data-lg-part=' + marker;
const row = (da = '', anc = section): InvRow => ({ tag: 'p', box: [0, 0, 80, 30], da, anc, t: 'Sample', fs: '14px' });
const inventory = (...rows: InvRow[]): Inv => ({ rows, iw: 390, sw: 390, ih: 800, sh: 800, htmlBg: 'none', bodyBg: 'none' });
const card = (inv: Inv, n = '1'): CaptureCard => ({ n, key: n, inv });
const page = (...cards: CaptureCard[]) => [{ width: 390, cap: { cards } }];
const text = { type: 'TextBlock' };
const content = { a: { components: [text, { type: 'Stack', children: [text, text] }, text, text] } };
const paths = [
  (m: string) => row(attrs(m)),
  (m: string) => row('', 'lg-text[' + attrs(m).replace(' ', ',') + '] < ' + section),
];
const proof = (inv: Inv, stored: Record<string, unknown> = content) => partOrder({ parts: [] }, stored, page(card(inv)));

it('keeps the stored marker and type past both attribute limits in the actual inventory', () => {
  const attributes = [...Array.from({ length: 7 }, (_, i) => ({ name: 'data-lg-x' + i, value: 'x' })),
    { name: 'data-component-type', value: 'TextBlock' }, { name: 'data-lg-part', value: 'TextBlock:2' }];
  const parentElement = { attributes: [{ name: 'data-lg-section-id', value: 'a' }] };
  const root = { tagName: 'CANVAS', childNodes: [], attributes, parentElement, getAttribute: () => null,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 10, height: 10 }) };
  const child = { ...root, attributes: [], parentElement: root };
  const inv: Inv = runInNewContext(call(INVENTORY), {
    document: { querySelectorAll: () => [root, child], body: {}, documentElement: {} },
    scrollY: 0, innerWidth: 390, innerHeight: 800, location: { href: '' },
    getComputedStyle: () => ({ backgroundImage: 'none', fontFamily: 'sans', boxShadow: 'none', transitionDuration: '0s',
      transform: 'none', filter: 'none', animationName: 'none' }),
  });
  expect(inv.rows[0]!.da!.split(' ')).toHaveLength(6);
  expect(inv.rows[1]!.anc).toContain('data-lg-part=TextBlock:2');
  expect([...locateAll(inv).values()].map(x => x.partIndex)).toEqual([2, 2]);
  expect(proof(inv).mismatches).toEqual([]);
});

it('targets an exception after a skipped subtree and allows gaps before, between and after drawn parts', () => {
  for (const draw of paths) {
    const sparse = inventory(draw('TextBlock:1'), draw('TextBlock:3'));
    expect([...locateAll(sparse).values()].map(l => l.partIndex)).toEqual([1, 3]);
    expect(proof(sparse).mismatches).toEqual([]);
    const cards = [1, 1, 3].map((i, n) => card(inventory(draw('TextBlock:' + i)), String(n)));
    const rows = cards.flatMap((c, n) => observePair(card(inventory({ ...row(), fs: n === 2 ? '22px' : '16px' }), c.n), c, 390))
      .filter(r => r.prop === 'text.size');
    const { v1, issues } = buildProposalV1(rows, { funnel: 'sample', shape: LOOK_SHAPE as unknown as LookShape, content, visible: () => true });
    expect(issues).toEqual([]);
    expect(v1.parts).toMatchObject([{ section: 'a', partType: 'TextBlock', partIndex: 3, key: 'text.size', value: 22 }]);
    const pt = v1.parts[0]!;
    expect(locatePart({ content_json: content.a }, pt.partType, pt.partIndex)?.nodePath).toEqual([2]);
    expect(partOrder(v1, content, page(...cards))).toEqual({ checked: 2, partKeys: 1, partCounts: 1, mismatches: [] });
    expect(partOrder({ parts: [{ ...pt, partIndex: 0 }] }, content, page(...cards)).mismatches).toHaveLength(1);
  }
});

it('uses the nearest same-type root and checks ancestor-only wrappers against stored nesting', () => {
  const outer = 'lg-stack[data-lg-part=Stack:0] < ' + section;
  const inner = 'lg-stack[data-lg-part=Stack:2] < ' + outer;
  const inv = inventory(row('data-lg-part=Stack:2', outer), row('', inner), row('', inner), row('', outer));
  expect([...locateAll(inv).values()].map(l => l.partIndex)).toEqual([2, 2, 2, 0]);
  const stack = { type: 'Stack' };
  expect(proof(inv, { a: { components: [{ ...stack, children: [stack, stack] }] } }).mismatches).toEqual([]);
  expect(proof(inv, { a: { components: [stack, stack, stack] } }).mismatches).not.toEqual([]);
});

it('restarts positions by section and reads the hover marker even when other hints change', () => {
  const first = row(attrs('TextBlock:2')), second = row(attrs('TextBlock:0'), '[data-lg-section-id=b]');
  const inv = inventory(first, second);
  const hovered = { ...second, da: second.da + ' data-lg-state=hover', bg: '#222222' };
  const c: CaptureCard = { ...card(inv), hover: [{ k: 'answer', t: 'Sample', rest: [second], hov: [hovered] }] };
  expect(observePair(c, c, 390).find(r => r.state === 'hover')).toMatchObject({ section: 'b', partIndex: 0 });
  expect(partOrder({ parts: [] }, { ...content, b: { components: [text] } }, page(c))).toMatchObject({ partCounts: 2, mismatches: [] });
});

it('refuses malformed, unverified, mixed, duplicate and reversed positions even without exceptions', () => {
  for (const draw of paths) {
    for (const m of ['', 'TextBlock:-1', 'TextBlock:1.2', 'TextBlock:01', 'Stack:0', 'TextBlock:5'])
      expect(proof(inventory(draw(m))).mismatches, m).not.toEqual([]);
    const one = draw('TextBlock:1');
    expect(proof(inventory(one, row('data-component-type=TextBlock'))).mismatches).not.toEqual([]);
    expect(proof(inventory(one, draw('TextBlock:0'))).mismatches).not.toEqual([]);
    expect(proof(inventory(one), {}).mismatches).not.toEqual([]);
    for (const picked of [row('data-component-type=TextBlock'), draw('TextBlock:5')]) {
      const c = { ...card(inventory(one)), picks: [{ what: 'click Sample', inv150: inventory(picked) }] };
      expect(partOrder({ parts: [] }, content, page(c)).mismatches).not.toEqual([]);
    }
  }
  expect(proof(inventory(row(attrs('TextBlock:2')), row(attrs('TextBlock:2')))).mismatches).not.toEqual([]);
  expect(proof(inventory(row(attrs('TextBlock:0'), ''))).mismatches).not.toEqual([]);
});

it('retains the complete DOM count proof for unmarked historical rows', () => {
  const inv = inventory(row('data-component-type=TextBlock'), row('', 'lg-text[data-component-type=TextBlock] < ' + section));
  expect([...locateAll(inv).values()].map(l => l.partIndex)).toEqual([0, 1]);
  expect(proof(inv, { a: { components: [text, text] } }).mismatches).toEqual([]);
  expect(proof(inv).mismatches).toMatchObject([{ what: 'part count', stored: 5, located: 2, indexes: [0, 1] }]);
});

it('passes measured text smoothing from inventory to the comparison', () => {
  function capture(webkitFontSmoothing: string) {
    const node = { tagName: 'BUTTON', attributes: [], childNodes: [{ nodeType: 3, textContent: 'Next' }],
      getAttribute: () => null, getBoundingClientRect: () => ({ x: 0, y: 0, width: 60, height: 30 }) };
    return card(runInNewContext(call(INVENTORY), {
      document: { querySelectorAll: () => [node], body: {}, documentElement: {},
        createRange: () => ({ selectNodeContents() {}, getClientRects: () => [] }) },
      scrollY: 0, innerWidth: 390, innerHeight: 800, location: { href: '' },
      getComputedStyle: () => ({ webkitFontSmoothing, backgroundImage: 'none', fontFamily: 'sans', fontSize: '14px',
        boxShadow: 'none', transitionDuration: '0s', transform: 'none', filter: 'none', animationName: 'none' }),
    }));
  }
  expect(observePair(capture('antialiased'), capture('auto'), 390)).toContainEqual(
    expect.objectContaining({ prop: 'text.smoothing', orig: 'antialiased', ours: 'auto' }));
});
