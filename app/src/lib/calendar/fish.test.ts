// The fish theme's drawing (calendar/fish.ts): a seed always the same fish (ume's generator, so a date keeps its fish),
// a whole SVG document as an image's data: URL (made once a seed), the banner's two never the same, the sea a month.
import { describe, expect, it } from 'vitest';
import { bannerSeeds, fishSrc, fishSvg, makeFish, seaVars } from './fish.ts';

describe('the fish', () => {
  it('a seed draws the same fish; another seed, mostly another', () => {
    expect(makeFish('2027-01-05')).toEqual(makeFish('2027-01-05'));
    const kinds = new Set(Array.from({ length: 31 }, (_, i) => JSON.stringify(makeFish(`2027-01-${String(i + 1).padStart(2, '0')}`))));
    expect(kinds.size).toBeGreaterThan(20);
  });
  it('an SVG document with no NaN or undefined in it; a bust and the whole figure differ', () => {
    for (let i = 0; i < 200; i++) {
      const f = makeFish(`seed-${i}`);
      for (const bust of [true, false]) {
        const s = fishSvg(f, bust);
        expect(s).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[-\d ]+">.*<\/svg>$/);
        expect(s).not.toMatch(/NaN|undefined|<script|on\w+=/);
      }
    }
    expect(fishSvg(makeFish('x'), true)).not.toBe(fishSvg(makeFish('x'), false));
  });
  it('as an image: a data: URL, the same string again for the same seed', () => {
    const a = fishSrc('2027-01-05', true);
    expect(a.startsWith('data:image/svg+xml,%3Csvg%20xmlns')).toBe(true);
    expect(fishSrc('2027-01-05', true)).toBe(a);
    expect(decodeURIComponent(a.slice('data:image/svg+xml,'.length))).toBe(fishSvg(makeFish('2027-01-05'), true));
  });
  it('the banner: a month’s two seeds, never the same fish', () => {
    for (let m = 1; m <= 12; m++) {
      const [l, r] = bannerSeeds(`2027-${String(m).padStart(2, '0')}`);
      expect(makeFish(l)).not.toBe(makeFish(r));
      expect(bannerSeeds(`2027-${String(m).padStart(2, '0')}`)).toEqual([l, r]);
    }
  });
  it('the sea a month: January blue, July the sea’s own', () => {
    expect(seaVars('2027-01')).toBe('--sea-top:#3d7fd9;--sea-bottom:#a9cdf5;--grid-line:#a9c6ee;--head-bg:#eaf2fd');
    expect(seaVars('2027-07')).toContain('--sea-top:#2fb9e8');
  });
});
